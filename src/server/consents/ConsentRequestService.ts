import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { formatChile } from "@/lib/chileTime";
import { fillBlocks, parseTemplateHtml, type Block } from "@/lib/documents/documentTemplate";
import { blocksToText, consentAnswerMatches, isSignatureDataUrl, SIGNER_RELATIONS, type SignerRelation } from "@/lib/consents/consentSigning";
import { documentContext, savePatientDocument } from "@/server/documents/PatientDocumentsService";
import { renderDocumentPdf } from "@/server/documents/documentPdf";
import { encryptField } from "@/server/security/fieldCrypto";
import { ensureClinicalKeyReady } from "@/server/security/clinicalCanary";
import { AuditService } from "@/server/audit/AuditService";
import { MessagingService } from "@/server/messaging/MessagingService";
import { publicAppUrl } from "@/server/appointments/actionLink";

/**
 * PA04 · Consentimientos por procedimiento: qué plantilla pide cada tratamiento o tipo de atención, el pedido de firma
 * (enlace al celular o tableta en recepción), la firma con verificación de identidad, el PDF archivado y la revocación.
 *
 * El enlace lleva un token al azar; se guarda solo su hash. Al enviar se guarda la copia fija del texto (con los datos
 * del paciente ya puestos): vale esa aunque la plantilla cambie después. Antes de mostrar el texto (que tiene datos
 * personales) se pide la fecha de nacimiento (o el RUT si no está registrada); 5 errores bloquean el enlace.
 */

export class ConsentError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export const MAX_VERIFY_ATTEMPTS = 5;
const LINK_DAYS = 7;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const consentLink = (token: string) => `${publicAppUrl()}/firmar/${token}`;

type Actor = { userId: string; role: string };

/** Requisitos de una cita: los consentimientos de los tratamientos de su plan y de su tipo de atención. */
async function requirementsFor(clinicId: string, input: { treatmentIds: string[]; attentionTypeKey?: string | null }) {
  const or = [
    ...(input.treatmentIds.length ? [{ treatmentId: { in: input.treatmentIds } }] : []),
    ...(input.attentionTypeKey ? [{ attentionTypeKey: input.attentionTypeKey }] : []),
  ];
  if (!or.length) return [];
  const rows = await prisma.treatmentConsentTemplate.findMany({ where: { clinicId, OR: or }, select: { templateId: true } });
  const ids = Array.from(new Set(rows.map((r) => r.templateId)));
  if (!ids.length) return [];
  return prisma.formTemplate.findMany({ where: { id: { in: ids }, clinicId, isActive: true, templateType: "CONSENT", body: { not: null } }, select: { id: true, name: true, version: true }, orderBy: { name: "asc" } });
}

async function appointmentScope(clinicId: string, appointmentId: string) {
  const appt = await prisma.appointment.findFirst({
    where: { id: appointmentId, clinicId },
    select: { id: true, patientId: true, startAt: true, attentionTypeKey: true, treatmentPlan: { select: { treatments: { select: { treatmentId: true } } } } },
  });
  if (!appt) throw new ConsentError("Cita no encontrada.", 404);
  return appt;
}

async function findByToken(token: string) {
  if (!token || token.length < 20 || token.length > 100) throw new ConsentError("Este enlace no es válido.", 404);
  const req = await prisma.consentRequest.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!req) throw new ConsentError("Este enlace no es válido.", 404);
  if (req.status === "SIGNED") throw new ConsentError("Este consentimiento ya fue firmado. Gracias.", 410);
  if (req.status === "CANCELLED") throw new ConsentError("Este enlace fue anulado por la clínica. Pide uno nuevo si lo necesitas.", 410);
  if (req.status === "LOCKED") throw new ConsentError("El enlace se bloqueó por demasiados intentos. Pide uno nuevo a la clínica.", 423);
  if (req.expiresAt.getTime() < Date.now()) throw new ConsentError("Este enlace venció. Pide uno nuevo a la clínica.", 410);
  return req;
}

/** Revisa la respuesta de identidad; cuenta los errores y bloquea el enlace al llegar al máximo. */
async function checkIdentity(req: { id: string; patientId: string; clinicId: string; failedAttempts: number }, answer: string) {
  const patient = await prisma.patient.findFirst({ where: { id: req.patientId, clinicId: req.clinicId }, select: { birthDate: true, run: true, firstName: true } });
  if (!patient) throw new ConsentError("Este enlace no es válido.", 404);
  if (consentAnswerMatches(answer, patient)) return patient;
  const updated = await prisma.consentRequest.update({ where: { id: req.id }, data: { failedAttempts: { increment: 1 } }, select: { failedAttempts: true } });
  if (updated.failedAttempts >= MAX_VERIFY_ATTEMPTS) {
    await prisma.consentRequest.updateMany({ where: { id: req.id, status: "PENDING" }, data: { status: "LOCKED" } });
    throw new ConsentError("El enlace se bloqueó por demasiados intentos. Pide uno nuevo a la clínica.", 423);
  }
  const left = MAX_VERIFY_ATTEMPTS - updated.failedAttempts;
  throw new ConsentError(`El dato no coincide con la ficha. Te quedan ${left} intento${left === 1 ? "" : "s"}.`, 403);
}

/** Datos de la firma (sin la verificación de identidad, que hace quien llama). */
type SignInput = { signerName: string; relation: SignerRelation; signature: string; accept: boolean; ip?: string | null; userAgent?: string | null };
type LoadedRequest = Awaited<ReturnType<typeof findByToken>>;

/**
 * Firma un pedido ya cargado y con la identidad ya verificada (enlace: fecha de nacimiento o RUT; portal: sesión del
 * paciente). Lo marca firmado una sola vez (dos envíos a la vez: solo uno gana), guarda el consentimiento con la copia
 * del texto, la firma cifrada, IP, navegador y hora, y archiva el PDF en Documentos.
 */
async function signLoaded(req: LoadedRequest, input: SignInput, via: "link" | "portal") {
  const where = via === "portal" ? "desde el portal del paciente" : req.channel === "KIOSK" ? "en recepción" : "a distancia";
  const signerName = input.signerName.trim().replace(/\s+/g, " ");
  if (!input.accept) throw new ConsentError("Debes marcar que leíste y aceptas el consentimiento.", 400);
  if (signerName.length < 3 || signerName.length > 120) throw new ConsentError("Escribe tu nombre completo.", 400);
  if (!SIGNER_RELATIONS.some((r) => r.value === input.relation)) throw new ConsentError("Indica quién firma.", 400);
  if (!isSignatureDataUrl(input.signature)) throw new ConsentError("Dibuja tu firma en el recuadro.", 400);

  const claimed = await prisma.consentRequest.updateMany({ where: { id: req.id, status: "PENDING" }, data: { status: "SIGNED", signedAt: new Date() } });
  if (claimed.count !== 1) throw new ConsentError("Este consentimiento ya fue firmado. Gracias.", 410);

  const blocks = req.textSnapshot as unknown as Block[];
  const relationLabel = SIGNER_RELATIONS.find((r) => r.value === input.relation)?.label ?? "";
  const now = new Date();
  const consent = await prisma.patientConsent.create({
    data: {
      clinicId: req.clinicId,
      patientId: req.patientId,
      scope: "PROCEDURE",
      textSnapshot: blocksToText(req.title, blocks),
      signerName,
      signature: encryptField(input.signature),
      recordedById: req.createdById,
      grantedAt: now,
      templateId: req.templateId,
      templateVersion: req.templateVersion,
      requestId: req.id,
      signerRelation: input.relation,
      ip: input.ip?.slice(0, 64) ?? null,
      userAgent: input.userAgent?.slice(0, 300) ?? null,
    },
  });

  // PDF archivado (si falla, el consentimiento ya quedó guardado; se informa en el registro).
  let documentId: string | null = null;
  try {
    const ctx = await documentContext({ clinicId: req.clinicId, patientId: req.patientId, actor: { userId: req.createdById, role: "SECRETARY" }, includeLogo: true });
    const png = Buffer.from(input.signature.slice(input.signature.indexOf(",") + 1), "base64");
    const pdf = renderDocumentPdf({
      letterhead: ctx.letterhead,
      title: req.title,
      blocks,
      signer: {
        name: signerName,
        detail: `${relationLabel} · Firmado el ${formatChile(now, "short")}${input.ip ? ` · IP ${input.ip}` : ""} · ${where}`,
        signature: png,
      },
      issuedLabel: `Versión ${req.templateVersion} de la plantilla`,
    });
    const doc = await savePatientDocument({
      clinicId: req.clinicId,
      patientId: req.patientId,
      pdf,
      title: `${req.title} (firmado)`,
      templateId: req.templateId,
      templateVersion: req.templateVersion,
      templateType: "CONSENT",
      status: "SIGNED",
      appointmentId: req.appointmentId,
      actor: { userId: req.createdById, role: "SECRETARY" },
      signedAt: now,
    });
    documentId = doc.id;
    await prisma.patientConsent.update({ where: { id: consent.id }, data: { documentId } });
    // F-019: firmado en el portal, el paciente ve su copia ahí mismo (por enlace o tableta, la clínica decide).
    if (via === "portal") await prisma.patientDocument.update({ where: { id: doc.id }, data: { portalVisible: true } });
  } catch (error) {
    console.error("[consentimiento] no se pudo archivar el PDF:", error instanceof Error ? error.message : error);
  }
  await prisma.consentRequest.update({ where: { id: req.id }, data: { consentId: consent.id, documentId } });
  await AuditService.record({
    clinicId: req.clinicId,
    actorId: req.createdById,
    actorName: signerName,
    module: "ficha",
    action: "consent_signed",
    entityType: "patient",
    entityId: req.patientId,
    summary: `${signerName} (${relationLabel.toLowerCase()}) firmó «${req.title}» ${where}`,
    security: true,
  });
  return { consentId: consent.id, documentId };
}

/** Pedido pendiente y vigente del propio paciente (portal). Otro paciente o sede: «no encontrado». */
async function findOwnedPending(clinicId: string, patientId: string, requestId: string) {
  const req = await prisma.consentRequest.findFirst({ where: { id: requestId, clinicId, patientId } });
  if (!req) throw new ConsentError("No encontramos ese consentimiento.", 404);
  if (req.status === "SIGNED") throw new ConsentError("Este consentimiento ya fue firmado. Gracias.", 410);
  if (req.status !== "PENDING") throw new ConsentError("Este consentimiento ya no está disponible para firmar. Pide uno nuevo a la clínica.", 410);
  if (req.expiresAt.getTime() < Date.now()) throw new ConsentError("Este pedido de firma venció. Pide uno nuevo a la clínica.", 410);
  return req;
}

export const ConsentRequestService = {
  requirementsFor,

  /** Plantillas de consentimiento con texto y a qué tratamientos y tipos de atención están asociadas. */
  async requirementsOf(clinicId: string, templateId: string) {
    const rows = await prisma.treatmentConsentTemplate.findMany({ where: { clinicId, templateId }, select: { treatmentId: true, attentionTypeKey: true } });
    return {
      treatmentIds: rows.map((r) => r.treatmentId).filter((x): x is string => Boolean(x)),
      attentionTypeKeys: rows.map((r) => r.attentionTypeKey).filter((x): x is string => Boolean(x)),
    };
  },

  /** Reemplaza las asociaciones de una plantilla de consentimiento (solo administración). */
  async setRequirements(clinicId: string, templateId: string, input: { treatmentIds: string[]; attentionTypeKeys: string[] }, actor: Actor) {
    const t = await prisma.formTemplate.findFirst({ where: { id: templateId, clinicId, templateType: "CONSENT" }, select: { id: true, name: true } });
    if (!t) throw new ConsentError("Plantilla no encontrada.", 404);
    const treatments = input.treatmentIds.length ? await prisma.treatment.findMany({ where: { id: { in: input.treatmentIds }, clinicId }, select: { id: true } }) : [];
    if (treatments.length !== new Set(input.treatmentIds).size) throw new ConsentError("Hay tratamientos que no son de esta sede.", 400);
    const keys = Array.from(new Set(input.attentionTypeKeys.map((k) => k.trim()).filter(Boolean))).slice(0, 50);
    await prisma.$transaction(
      async (tx) => {
        await tx.treatmentConsentTemplate.deleteMany({ where: { clinicId, templateId } });
        const data = [...treatments.map((x) => ({ clinicId, templateId, treatmentId: x.id, attentionTypeKey: null })), ...keys.map((k) => ({ clinicId, templateId, treatmentId: null, attentionTypeKey: k }))];
        if (data.length) await tx.treatmentConsentTemplate.createMany({ data });
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
    await AuditService.record({ clinicId, actorId: actor.userId, module: "configuracion", action: "consent_requirements_updated", entityType: "form_template", entityId: templateId, summary: `Cambió dónde se pide el consentimiento «${t.name}»` });
  },

  /** Estado de los consentimientos que pide una cita (para el panel de la cita y el inicio de la atención). */
  async forAppointment(clinicId: string, appointmentId: string, attentionTypeKey?: string | null) {
    const appt = await appointmentScope(clinicId, appointmentId);
    const required = await requirementsFor(clinicId, {
      treatmentIds: appt.treatmentPlan?.treatments.map((t) => t.treatmentId) ?? [],
      attentionTypeKey: attentionTypeKey ?? appt.attentionTypeKey,
    });
    if (!required.length) return { patientId: appt.patientId, items: [] };
    const ids = required.map((r) => r.id);
    const [consents, requests] = await Promise.all([
      prisma.patientConsent.findMany({ where: { clinicId, patientId: appt.patientId, templateId: { in: ids }, revokedAt: null }, orderBy: { grantedAt: "desc" }, select: { id: true, templateId: true, grantedAt: true, signerName: true, documentId: true } }),
      prisma.consentRequest.findMany({ where: { clinicId, patientId: appt.patientId, templateId: { in: ids }, status: "PENDING", expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, select: { id: true, templateId: true, channel: true, createdAt: true, expiresAt: true, sentVia: true } }),
    ]);
    return {
      patientId: appt.patientId,
      items: required.map((t) => {
        const consent = consents.find((c) => c.templateId === t.id);
        const request = requests.find((r) => r.templateId === t.id);
        return {
          templateId: t.id,
          title: t.name,
          status: consent ? ("signed" as const) : request ? ("pending" as const) : ("missing" as const),
          signedAt: consent?.grantedAt.toISOString() ?? null,
          signerName: consent?.signerName ?? null,
          documentId: consent?.documentId ?? null,
          request: request ? { id: request.id, channel: request.channel, expiresAt: request.expiresAt.toISOString(), sentVia: request.sentVia } : null,
        };
      }),
    };
  },

  /** Nombres de los consentimientos que faltan para iniciar la atención (vacío si no pide ninguno). */
  async missingForStart(clinicId: string, appointmentId: string, attentionTypeKey?: string | null) {
    const { items } = await this.forAppointment(clinicId, appointmentId, attentionTypeKey);
    return items.filter((i) => i.status !== "signed").map((i) => i.title);
  },

  /**
   * Crea el pedido de firma con la copia fija del texto. LINK: devuelve el enlace y, si se pide, lo envía por el canal
   * del paciente (WhatsApp o correo). KIOSK: el enlace se usa solo en la tableta de recepción. Anula los pedidos
   * pendientes anteriores de la misma plantilla para ese paciente.
   */
  async create(input: { clinicId: string; patientId: string; appointmentId?: string | null; templateId: string; channel: "LINK" | "KIOSK"; send?: boolean; actor: Actor }) {
    const t = await prisma.formTemplate.findFirst({ where: { id: input.templateId, clinicId: input.clinicId, isActive: true, templateType: "CONSENT" }, select: { id: true, name: true, body: true, version: true, includeLogo: true } });
    if (!t?.body) throw new ConsentError("Plantilla de consentimiento no encontrada.", 404);
    const ctx = await documentContext({ clinicId: input.clinicId, patientId: input.patientId, appointmentId: input.appointmentId, actor: input.actor, includeLogo: false });
    const { blocks } = fillBlocks(parseTemplateHtml(t.body), ctx.values);
    const token = randomBytes(32).toString("base64url");
    const now = Date.now();
    const untilAppointment = ctx.appointment ? ctx.appointment.startAt.getTime() + 24 * 3600_000 : 0;
    const expiresAt = new Date(input.channel === "KIOSK" ? now + 2 * 3600_000 : Math.max(now + 3600_000, Math.min(now + LINK_DAYS * 24 * 3600_000, untilAppointment || Infinity)));
    const request = await prisma.$transaction(
      async (tx) => {
        await tx.consentRequest.updateMany({ where: { clinicId: input.clinicId, patientId: input.patientId, templateId: t.id, status: "PENDING" }, data: { status: "CANCELLED", cancelledAt: new Date() } });
        return tx.consentRequest.create({
          data: {
            clinicId: input.clinicId,
            patientId: input.patientId,
            appointmentId: ctx.appointment?.id ?? null,
            templateId: t.id,
            templateVersion: t.version,
            title: t.name,
            textSnapshot: blocks as never,
            tokenHash: hashToken(token),
            channel: input.channel,
            expiresAt,
            createdById: input.actor.userId,
          },
        });
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
    const url = consentLink(token);
    let sent: string | null = null;
    let sendError: string | null = null;
    if (input.channel === "LINK" && input.send) {
      try {
        const result = await MessagingService.send({
          clinicId: input.clinicId,
          patientId: input.patientId,
          channel: "auto",
          template: "firma_consentimiento",
          variables: [ctx.patient.firstName, ctx.clinic.name, t.name, url],
          purpose: "consentimiento",
          createdByUserId: input.actor.userId,
        });
        if (result.status === "SENT" || result.status === "QUEUED") {
          sent = String(result.channel);
          await prisma.consentRequest.update({ where: { id: request.id }, data: { sentVia: [sent] } });
        } else sendError = result.reason ?? "No se pudo enviar el enlace: copia el enlace y envíalo tú.";
      } catch (error) {
        sendError = error instanceof Error ? error.message : "No se pudo enviar el enlace.";
      }
    }
    await AuditService.record({
      clinicId: input.clinicId,
      actorId: input.actor.userId,
      module: "ficha",
      action: input.channel === "KIOSK" ? "consent_kiosk_opened" : "consent_link_created",
      entityType: "patient",
      entityId: input.patientId,
      summary: input.channel === "KIOSK" ? `Abrió la firma en tableta de «${t.name}»` : `Creó el enlace de firma de «${t.name}»${sent ? ` y lo envió por ${sent === "whatsapp" ? "WhatsApp" : "correo"}` : ""}`,
    });
    return { id: request.id, token, url, expiresAt: request.expiresAt.toISOString(), sent, sendError };
  },

  /** Lo que la página pública muestra antes de verificar: sede, título y qué dato se pide. */
  async publicInfo(token: string) {
    const req = await findByToken(token);
    const [clinic, patient] = await Promise.all([
      prisma.clinic.findUnique({ where: { id: req.clinicId }, select: { name: true, logo: true } }),
      prisma.patient.findUnique({ where: { id: req.patientId }, select: { birthDate: true } }),
    ]);
    return {
      clinicName: clinic?.name ?? "",
      clinicLogo: clinic?.logo && /^https:\/\//.test(clinic.logo) ? clinic.logo : null,
      title: req.title,
      verifyWith: patient?.birthDate ? ("birthDate" as const) : ("run" as const),
      expiresAt: req.expiresAt.toISOString(),
      relations: SIGNER_RELATIONS,
    };
  },

  /** Verifica la identidad y devuelve el texto a firmar (copia fija). */
  async verify(token: string, answer: string) {
    const req = await findByToken(token);
    const patient = await checkIdentity(req, answer);
    return { patientFirstName: patient.firstName, title: req.title, blocks: req.textSnapshot as unknown as Block[] };
  },

  /**
   * Firma: vuelve a verificar, marca el pedido como firmado una sola vez (dos envíos a la vez: solo uno gana), guarda el
   * consentimiento con la copia del texto, la firma cifrada, IP, navegador y hora, y archiva el PDF en Documentos.
   */
  async sign(token: string, input: SignInput & { answer: string }) {
    await ensureClinicalKeyReady();
    const req = await findByToken(token);
    await checkIdentity(req, input.answer);
    return signLoaded(req, input, "link");
  },

  /** F-019 · Pedidos de firma pendientes del paciente, para el portal. */
  async portalPending(clinicId: string, patientId: string) {
    return prisma.consentRequest.findMany({
      where: { clinicId, patientId, status: "PENDING", expiresAt: { gt: new Date() } },
      select: { id: true, title: true, expiresAt: true, createdAt: true },
      orderBy: { createdAt: "asc" },
      take: 20,
    });
  },

  /** F-019 · Abre un pedido propio desde el portal: la sesión del paciente reemplaza la verificación del enlace. */
  async portalOpen(clinicId: string, patientId: string, requestId: string) {
    const req = await findOwnedPending(clinicId, patientId, requestId);
    const patient = await prisma.patient.findFirst({ where: { id: patientId, clinicId }, select: { firstName: true } });
    return { patientFirstName: patient?.firstName ?? "", title: req.title, blocks: req.textSnapshot as unknown as Block[] };
  },

  async portalSign(clinicId: string, patientId: string, requestId: string, input: SignInput) {
    await ensureClinicalKeyReady();
    const req = await findOwnedPending(clinicId, patientId, requestId);
    return signLoaded(req, input, "portal");
  },

  /** Anula un pedido pendiente (la tableta lo hace al cancelar con PIN). */
  async cancel(clinicId: string, requestId: string, actor: Actor) {
    const req = await prisma.consentRequest.findFirst({ where: { id: requestId, clinicId }, select: { id: true, status: true, patientId: true, title: true } });
    if (!req) throw new ConsentError("Pedido no encontrado.", 404);
    if (req.status !== "PENDING") return { status: req.status };
    await prisma.consentRequest.update({ where: { id: req.id }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    await AuditService.record({ clinicId, actorId: actor.userId, module: "ficha", action: "consent_request_cancelled", entityType: "patient", entityId: req.patientId, summary: `Anuló el pedido de firma de «${req.title}»` });
    return { status: "CANCELLED" };
  },

  /** Revoca un consentimiento con su motivo (queda la fecha, quién y por qué). */
  async revoke(input: { clinicId: string; patientId: string; consentId: string; reason: string; actor: Actor }) {
    const reason = input.reason.trim();
    if (reason.length < 5) throw new ConsentError("Escribe el motivo de la revocación.", 400);
    const consent = await prisma.patientConsent.findFirst({ where: { id: input.consentId, clinicId: input.clinicId, patientId: input.patientId }, select: { id: true, revokedAt: true, scope: true } });
    if (!consent) throw new ConsentError("Consentimiento no encontrado.", 404);
    if (consent.revokedAt) throw new ConsentError("Este consentimiento ya estaba revocado.", 409);
    await prisma.patientConsent.update({ where: { id: consent.id }, data: { revokedAt: new Date(), revokeReason: reason.slice(0, 500), revokedById: input.actor.userId } });
    await AuditService.record({
      clinicId: input.clinicId,
      actorId: input.actor.userId,
      module: "ficha",
      action: "consent_revoked",
      entityType: "patient",
      entityId: input.patientId,
      summary: `Revocó un consentimiento (${consent.scope}): ${reason.slice(0, 200)}`,
      security: true,
    });
  },
};
