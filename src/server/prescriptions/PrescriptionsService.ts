import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { formatRun } from "@/lib/run";
import { formatChile } from "@/lib/chileTime";
import { blockRuns, fillBlocks, parseTemplateHtml, type Block } from "@/lib/documents/documentTemplate";
import {
  CONTROL_LABEL,
  DURATIONS,
  FREQUENCIES,
  PrescriptionError,
  ROUTES,
  allergyWarnings,
  cleanItems,
  cleanNotes,
  correctedName,
  drugFacts,
  drugKey,
  normalize,
  posology,
  prescriptionControl,
  prescriptionText,
  planHasVademecum,
  searchVademecum,
  splitAtVariable,
  vademecumEntry,
  type DrugFacts,
  type RxItem,
  type RxWarning,
} from "@/lib/prescriptions/prescriptions";
import { prescriberStatus } from "@/lib/prescriptions/prescribers";
import { searchAliases, withCatalog } from "@/lib/prescriptions/recognize";
import type { DrugControl } from "@/lib/prescriptions/vademecum";
import { queryTerms, rankMedications } from "@/lib/prescriptions/ispCatalog";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";
import { renderDocumentPdf, type SignerInput } from "@/server/documents/documentPdf";
import { documentContext, imageBytes, savePatientDocument } from "@/server/documents/PatientDocumentsService";
import { getEntitlements } from "@/server/plans/EntitlementsService";
import { AuditService } from "@/server/audit/AuditService";
import { allergiesOf, patientAllergies, writeBackground, type PatientAllergies } from "@/server/clinical/patientBackground";

/**
 * F-006 · Recetas: se arman con el vademécum (Plus y Total; en Esencial y Consulta se escriben a mano), cada medicamento con
 * su posología, y se emiten como PDF en Documentos del paciente (tipo PRESCRIPTION, con la plantilla de receta de la
 * sede si existe y la firma de quien receta). Se pueden publicar en el portal (F-019), repetir y anular.
 * Todo es clínico: lo ve el personal clínico con el PIN de la ficha; receta solo un profesional.
 */

type Actor = { userId: string; role: string; clinicId: string };

const enc = (v: string) => encryptField(v);
const dec = (v: string | null | undefined) => (v ? decryptField(v) : null);

function readItems(raw: string): RxItem[] {
  try {
    const parsed = JSON.parse(decryptField(raw));
    return Array.isArray(parsed) ? (parsed as RxItem[]) : [];
  } catch {
    return [];
  }
}

/** Marca que no conocemos: el registro del ISP dice qué principio activo tiene y con qué receta se vende. */
async function catalogRows(name: string) {
  const first = normalize(name).split(" ").find((w) => w.length >= 4);
  if (!first) return [];
  const rows = await prisma.medication
    .findMany({ where: { searchText: { startsWith: first } }, take: 40, select: { brandName: true, activeIngredient: true, saleCondition: true } })
    .catch(() => []);
  return rows.filter((r) => normalize(r.brandName).split(" ")[0] === first);
}

async function factsFor(names: string[]): Promise<(name: string) => DrugFacts> {
  const known = new Map<string, DrugFacts>();
  for (const name of Array.from(new Set(names))) {
    const facts = drugFacts(name);
    known.set(name, facts.unknown || facts.unsure ? withCatalog(facts, await catalogRows(name)) : facts);
  }
  return (name) => known.get(name) ?? drugFacts(name);
}

/** Alergias y tipo de receta de cada medicamento. Lo que no se pudo revisar se dice: nunca pasa en silencio. */
async function reviewOf(names: string[], allergies: PatientAllergies) {
  const factsOf = await factsFor(names);
  const warnings: RxWarning[] = allergies.status === "recorded" ? allergyWarnings(names.map((name) => ({ name })), allergies.text, factsOf) : [];
  if (allergies.status === "missing") warnings.unshift({ item: "", kind: "unknown", reason: "No pudimos revisar alergias: nadie ha anotado si tiene." });
  if (allergies.status === "unreadable") warnings.unshift({ item: "", kind: "unknown", reason: "No pudimos leer las alergias de su ficha. Pregúntale antes de recetar y avísale a administración." });
  const notes = names.flatMap((item) => {
    const facts = factsOf(item);
    if (!facts.unknown && !facts.unsure) return [];
    return [{ item, text: "No sabemos si necesita receta retenida o cheque: confírmalo tú.", suggestion: facts.suggestion ? correctedName(item, facts.suggestion) : null }];
  });
  return { warnings, notes, control: prescriptionControl(names.map((name) => ({ name })), factsOf) };
}

/**
 * Receta solo quien atiende (rol profesional o perfil de profesional, p. ej. una dueña que atiende) y tiene una
 * profesión que puede recetar. Sin profesión anotada no se bloquea: se pide completarla.
 */
async function assertPrescriber(actor: Actor): Promise<"yes" | "unknown"> {
  const profile = await prisma.doctorProfile.findFirst({ where: { userId: actor.userId }, select: { specialty: true, profession: { select: { slug: true, name: true } } } });
  if (!profile && actor.role !== "DOCTOR") throw new PrescriptionError("Solo un profesional que atiende puede emitir recetas.", 403);
  const status = prescriberStatus(profile);
  if (status === "no") throw new PrescriptionError("Tu profesión no emite recetas de medicamentos. Lo que recomiendes escríbelo en las indicaciones.", 403);
  return status;
}

async function rxTemplate(clinicId: string, doctorId: string) {
  return prisma.formTemplate.findFirst({
    where: { clinicId, templateType: "PRESCRIPTION", isActive: true, body: { not: null }, OR: [{ ownerDoctorId: doctorId }, { ownerDoctorId: null }] },
    orderBy: [{ ownerDoctorId: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
    select: { id: true, name: true, body: true, version: true, includeLogo: true },
  });
}

const textBlock = (text: string, bold = false): Block => ({ kind: "p", align: "left", runs: [{ text, bold, italic: false }] });

/** Diagnóstico escrito en la consulta (sección «diagnosis», guardada como Observation cifrada). */
async function consultationDiagnosis(clinicId: string, appointmentId: string): Promise<string | null> {
  const visit = await prisma.clinicalVisit.findFirst({ where: { clinicId, appointmentId }, select: { id: true }, orderBy: { createdAt: "desc" } }).catch(() => null);
  if (!visit) return null;
  const obs = await prisma.observation
    .findFirst({ where: { clinicalVisitId: visit.id, code: "diagnosis" }, orderBy: { updatedAt: "desc" }, select: { valueString: true } })
    .catch(() => null);
  const v = obs?.valueString ? decryptField(obs.valueString) : "";
  return v.trim() || null;
}

/** 4.1 · Registro sanitario del ISP (tabla Medication), si se cargó con scripts/import-vademecum.ts. */
async function searchIspCatalog(q: string, limit = 8) {
  const terms = queryTerms(q);
  if (!terms.length) return [];
  const rows = await prisma.medication
    .findMany({
      where: { active: true, AND: terms.map((t) => ({ searchText: { contains: t } })) },
      take: 60,
      select: { brandName: true, activeIngredient: true, form: true, strength: true, saleCondition: true },
    })
    .catch(() => []);
  return rankMedications(rows, q).slice(0, limit);
}

async function renderPdf(input: { clinicId: string; patientId: string; appointmentId: string | null; doctorId: string; actorId: string; number: number; items: RxItem[]; notes: string | null; control: DrugControl | null; allergies: PatientAllergies }) {
  const template = await rxTemplate(input.clinicId, input.doctorId);
  const ctx = await documentContext({
    clinicId: input.clinicId,
    patientId: input.patientId,
    appointmentId: input.appointmentId,
    actor: { userId: input.doctorId, role: "DOCTOR" },
    includeLogo: template?.includeLogo ?? true,
  });
  let blocks: Block[];
  // 4.1 · Variables de la receta en la plantilla de la sede: {{consulta.receta}} marca dónde va la tabla,
  // {{consulta.indicaciones}} y {{consulta.diagnostico}} se rellenan con lo de la receta y la consulta.
  let templateAfter: Block[] = [];
  let templateHasNotes = false;
  if (template?.body) {
    const parsed = parseTemplateHtml(template.body);
    const uses = (key: string) => parsed.some((b) => blockRuns(b).some((r) => r.variable === key));
    templateHasNotes = uses("consulta.indicaciones");
    const diagnosis = uses("consulta.diagnostico") && input.appointmentId ? await consultationDiagnosis(input.clinicId, input.appointmentId) : null;
    const values = { ...ctx.values, "consulta.receta": prescriptionText(input.items, null), "consulta.indicaciones": input.notes, "consulta.diagnostico": diagnosis };
    const split = splitAtVariable(parsed, "consulta.receta");
    blocks = fillBlocks(split.before, values).blocks;
    templateAfter = fillBlocks(split.after, values).blocks;
  } else {
    const p = ctx.patient;
    blocks = [
      textBlock(`Paciente: ${p.firstName} ${p.lastName}`.trim() + (p.run ? ` · RUT ${formatRun(p.run)}` : "")),
      ...(ctx.values["paciente.edad"] ? [textBlock(`Edad: ${ctx.values["paciente.edad"]}`)] : []),
    ];
  }
  // La farmacia y el paciente también la ven: es la última barrera.
  blocks.push(textBlock(`Alergias: ${input.allergies.text.replace(/\s+/g, " ").slice(0, 300) || "no informadas"}`, input.allergies.status === "recorded"));
  if (input.control) blocks.push(textBlock(CONTROL_LABEL[input.control], true));
  const after: Block[] = [];
  const withNotes = input.items.filter((i) => i.instructions);
  if (withNotes.length) after.push(textBlock("Indicaciones por medicamento", true), ...withNotes.map((i) => textBlock(`${i.name}: ${i.instructions}`)));
  if (input.notes && !templateHasNotes) after.push(textBlock("Indicaciones generales", true), ...input.notes.split("\n").map((line) => textBlock(line)));
  after.push(...templateAfter);
  const pro = ctx.professional;
  const signer: SignerInput | null = pro.name
    ? {
        name: pro.name,
        detail: [pro.specialty, pro.rut ? `RUT ${formatRun(pro.rut)}` : null].filter(Boolean).join(" · ") || null,
        // La firma dibujada solo la pone el mismo profesional que receta.
        signature: input.actorId === input.doctorId ? await imageBytes(pro.signatureUrl) : null,
      }
    : null;
  const pdf = renderDocumentPdf({
    letterhead: ctx.letterhead,
    title: `${template?.name ?? "Receta médica"} · N.º ${input.number}`,
    blocks,
    table: {
      columns: [
        { label: "Medicamento", weight: 38 },
        { label: "Posología", weight: 46 },
        { label: "Cantidad", weight: 16 },
      ],
      rows: input.items.map((i) => [[i.name, i.presentation].filter(Boolean).join(" "), posology(i) || "Según indicación", i.quantity]),
    },
    after,
    signer,
    issuedLabel: `Emitida el ${formatChile(ctx.now, "date")}`,
  });
  return { pdf, template };
}

async function names(ids: string[]) {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (!unique.length) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } });
  return new Map(users.map((u) => [u.id, `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim() || u.email]));
}

export const PrescriptionsService = {
  /** Lo que necesita el armador: si hay vademécum en el plan, listas de vía/frecuencia/duración y las alergias. */
  async setup(actor: Actor, patientId: string) {
    const patient = await prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true } });
    if (!patient) throw new PrescriptionError("Paciente no encontrado.", 404);
    const [ent, allergies, prescriber] = await Promise.all([
      getEntitlements(actor.clinicId),
      patientAllergies(actor.clinicId, patientId),
      assertPrescriber(actor).catch(() => "no" as const),
    ]);
    // `askProfession`: no sabemos su profesión; puede recetar, pero se le pide completarla.
    return { vademecum: planHasVademecum(ent.planKey), routes: ROUTES, frequencies: FREQUENCIES, durations: DURATIONS, allergies, canPrescribe: prescriber !== "no", askProfession: prescriber === "unknown" };
  },

  /** Revisión en vivo mientras se arma la receta. `allergies` es lo que se está anotando, si la ficha no tenía nada. */
  async review(actor: Actor, patientId: string, input: { names: string[]; allergies?: string | null }) {
    const patient = await prisma.patient.findFirst({ where: { id: patientId, clinicId: actor.clinicId }, select: { id: true } });
    if (!patient) throw new PrescriptionError("Paciente no encontrado.", 404);
    const saved = await patientAllergies(actor.clinicId, patientId);
    const allergies = saved.status === "missing" && input.allergies?.trim() ? allergiesOf(input.allergies) : saved;
    return { allergies: saved, ...(await reviewOf(input.names, allergies)) };
  },

  /**
   * Buscador: vademécum y registro del ISP (Plus y Total) más los medicamentos que la sede ya recetó, cada uno con las posologías
   * que este profesional usó antes con él (las 3 más recientes y distintas).
   */
  async search(actor: Actor, q: string) {
    const ent = await getEntitlements(actor.clinicId);
    const withCatalog = planHasVademecum(ent.planKey);
    const fromCatalog = withCatalog ? searchVademecum(q, 10) : [];
    const fromIsp = withCatalog ? await searchIspCatalog(q) : [];
    const recent = await prisma.prescription.findMany({
      where: { clinicId: actor.clinicId, voidedAt: null },
      orderBy: { createdAt: "desc" },
      take: 150,
      select: { items: true, doctorId: true, drugKeys: true },
    });
    const needle = drugKey(q);
    const mine = new Map<string, { name: string; presentation: string; used: Omit<RxItem, "name" | "presentation" | "instructions">[] }>();
    for (const rx of recent) {
      if (needle.length >= 2 && !rx.drugKeys.some((k) => k.includes(needle))) continue;
      for (const item of readItems(rx.items)) {
        const key = drugKey(item.name);
        if (needle.length >= 2 && !key.includes(needle)) continue;
        const slot = mine.get(key) ?? { name: item.name, presentation: item.presentation, used: [] };
        if (rx.doctorId === actor.userId && slot.used.length < 3) {
          const p = { dose: item.dose, route: item.route, frequency: item.frequency, duration: item.duration, quantity: item.quantity };
          if (!slot.used.some((u) => posology(u) === posology(p) && u.quantity === p.quantity)) slot.used.push(p);
        }
        mine.set(key, slot);
      }
    }
    type Result = { name: string; group: string; forms: string[]; control: DrugControl | null; used: Omit<RxItem, "name" | "presentation" | "instructions">[]; source: "vademecum" | "isp" | "history" };
    const results: Result[] = fromCatalog.map((e) => ({ name: e.name, group: e.group, forms: e.forms, control: e.control ?? null, used: mine.get(drugKey(e.name))?.used ?? [], source: "vademecum" }));
    // Marcas conocidas («ravo» → «Ravotril (Clonazepam)»): el nombre lleva su principio activo.
    for (const a of withCatalog ? searchAliases(q) : []) {
      results.unshift({ name: a.name, group: a.entry.group, forms: a.entry.forms, control: a.entry.control ?? null, used: mine.get(drugKey(a.name))?.used ?? [], source: "vademecum" });
    }
    // Nombres comerciales del registro del ISP, con su condición de venta (receta retenida o cheque).
    for (const m of fromIsp) {
      const name = `${m.brandName} (${m.activeIngredient})`;
      if (results.some((r) => drugKey(r.name) === drugKey(name))) continue;
      const control: DrugControl | null = m.saleCondition === "CHEQUE" ? "cheque" : m.saleCondition === "RETENIDA" ? "retenida" : null;
      results.push({ name, group: "Registro ISP", forms: [[m.form, m.strength].filter(Boolean).join(" ")].filter(Boolean), control, used: mine.get(drugKey(name))?.used ?? [], source: "isp" });
    }
    for (const [key, m] of Array.from(mine.entries())) {
      if (results.some((r) => drugKey(r.name) === key)) continue;
      const facts = drugFacts(m.name);
      // En Básico solo aparecen los ya usados en la sede (sin el resto del vademécum).
      results.push({ name: m.name, group: vademecumEntry(m.name)?.group ?? facts.families[0] ?? "Usado en la sede", forms: m.presentation ? [m.presentation] : [], control: facts.control, used: m.used, source: "history" });
      if (results.length >= 15) break;
    }
    return results;
  },

  async list(actor: Actor, patientId: string) {
    const rows = await prisma.prescription.findMany({
      where: { clinicId: actor.clinicId, patientId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const who = await names(rows.flatMap((r) => [r.doctorId, r.voidedById ?? ""]));
    return rows.map((r) => ({
      id: r.id,
      number: r.number,
      createdAt: r.createdAt.toISOString(),
      doctor: who.get(r.doctorId) ?? "",
      doctorId: r.doctorId,
      items: readItems(r.items),
      notes: dec(r.notes),
      text: prescriptionText(readItems(r.items), dec(r.notes), r.number),
      control: r.control,
      documentId: r.documentId,
      appointmentId: r.appointmentId,
      voided: r.voidedAt ? { at: r.voidedAt.toISOString(), by: who.get(r.voidedById ?? "") ?? "", reason: r.voidReason } : null,
    }));
  },

  /** Recetas de cada cita, en el orden en que se emitieron: son las que salen en el documento de la atención. */
  async forAppointments(clinicId: string, appointmentIds: string[]) {
    const out = new Map<string, Array<{ text: string; voided: boolean }>>();
    if (!appointmentIds.length) return out;
    const rows = await prisma.prescription.findMany({ where: { clinicId, appointmentId: { in: appointmentIds } }, orderBy: { createdAt: "asc" }, select: { appointmentId: true, items: true, notes: true, number: true, voidedAt: true } });
    for (const r of rows) out.set(r.appointmentId!, [...(out.get(r.appointmentId!) ?? []), { text: prescriptionText(readItems(r.items), dec(r.notes), r.number), voided: Boolean(r.voidedAt) }]);
    return out;
  },

  async forAppointment(clinicId: string, appointmentId: string) {
    return (await this.forAppointments(clinicId, [appointmentId])).get(appointmentId) ?? [];
  },

  /**
   * Emite la receta. Si algún medicamento choca con las alergias registradas, pide confirmación (409 con los avisos);
   * con `acknowledgeAllergies` se emite y queda en la auditoría que se recetó sabiendo el aviso. Lo mismo si algo no se
   * pudo revisar. `allergies` anota las alergias en la ficha cuando nadie lo había hecho.
   */
  async create(actor: Actor, input: { patientId: string; appointmentId?: string | null; items: unknown; notes?: unknown; acknowledgeAllergies?: boolean; publish?: boolean; allergies?: string | null }) {
    await assertPrescriber(actor);
    const patient = await prisma.patient.findFirst({ where: { id: input.patientId, clinicId: actor.clinicId }, select: { id: true } });
    if (!patient) throw new PrescriptionError("Paciente no encontrado.", 404);
    const items = cleanItems(input.items);
    const notes = cleanNotes(input.notes);
    const appointment = input.appointmentId
      ? await prisma.appointment.findFirst({ where: { id: input.appointmentId, clinicId: actor.clinicId, patientId: input.patientId }, select: { id: true } })
      : null;
    if (input.appointmentId && !appointment) throw new PrescriptionError("La cita no es de este paciente.");
    let allergies = await patientAllergies(actor.clinicId, input.patientId);
    if (allergies.status === "missing" && input.allergies?.trim()) {
      await writeBackground({ clinicId: actor.clinicId, patientId: input.patientId, authorId: actor.userId, changes: { allergies: input.allergies } });
      allergies = allergiesOf(input.allergies);
    }
    const { warnings, control } = await reviewOf(items.map((i) => i.name), allergies);
    if (warnings.length && !input.acknowledgeAllergies) {
      throw new PrescriptionError("Revisa los avisos antes de emitir la receta.", 409, "ALLERGY", warnings);
    }

    let rx: { id: string; number: number } | null = null;
    for (let attempt = 0; attempt < 4 && !rx; attempt++) {
      try {
        rx = await prisma.$transaction(
          async (tx) => {
            const last = await tx.prescription.aggregate({ where: { clinicId: actor.clinicId }, _max: { number: true } });
            return tx.prescription.create({
              data: {
                clinicId: actor.clinicId,
                patientId: input.patientId,
                number: (last._max.number ?? 0) + 1,
                appointmentId: appointment?.id ?? null,
                doctorId: actor.userId,
                items: enc(JSON.stringify(items)),
                notes: notes ? enc(notes) : null,
                drugKeys: Array.from(new Set(items.map((i) => drugKey(i.name)))),
                control,
                createdById: actor.userId,
              },
              select: { id: true, number: true },
            });
          },
          { timeout: 20_000, maxWait: 10_000 },
        );
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 3) continue;
        throw error;
      }
    }
    if (!rx) throw new PrescriptionError("No se pudo emitir la receta. Prueba de nuevo.", 409);

    const { number } = rx;
    const rxId = rx.id;
    const issue = async () => {
      const { pdf, template } = await renderPdf({ clinicId: actor.clinicId, patientId: input.patientId, appointmentId: appointment?.id ?? null, doctorId: actor.userId, actorId: actor.userId, number, items, notes, control, allergies });
      const doc = await savePatientDocument({
        clinicId: actor.clinicId,
        patientId: input.patientId,
        pdf,
        title: `Receta N.º ${number}`,
        templateId: template?.id ?? null,
        templateVersion: template?.version ?? null,
        templateType: "PRESCRIPTION",
        status: "ISSUED",
        appointmentId: appointment?.id ?? null,
        actor,
        category: "PRESCRIPTION",
      });
      await prisma.$transaction([
        prisma.prescription.update({ where: { id: rxId }, data: { documentId: doc.id } }),
        ...(input.publish ? [prisma.patientDocument.update({ where: { id: doc.id }, data: { portalVisible: true, sentAt: new Date(), sentVia: ["portal"] } })] : []),
      ]);
      return doc;
    };
    // Todo o nada: sin PDF no hay receta, así un reintento no deja dos.
    const doc = await issue().catch(async (error) => {
      await prisma.prescription.deleteMany({ where: { id: rxId, documentId: null } });
      throw error;
    });
    const risky = warnings.filter((w) => w.kind === "allergy" && w.item).map((w) => w.item);
    const unchecked = warnings.filter((w) => w.kind === "unknown");
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: "prescription_issued",
      entityType: "patient",
      entityId: input.patientId,
      summary:
        `Emitió la receta N.º ${rx.number} (${items.length} ${items.length === 1 ? "medicamento" : "medicamentos"})` +
        (risky.length ? `, confirmando el aviso de alergia en ${risky.join(", ")}` : "") +
        (unchecked.length ? `, sin poder revisar alergias${unchecked.some((w) => !w.item) ? "" : ` en ${unchecked.map((w) => w.item).join(", ")}`}` : "") +
        (input.publish ? " y la publicó en el portal" : ""),
    });
    return { id: rx.id, number: rx.number, documentId: doc.id, text: prescriptionText(items, notes, rx.number), control, warnings };
  },

  /** Anula una receta: la marca, la saca del portal y deja el PDF como anulado. La anula quien recetó o administración. */
  async void(actor: Actor, id: string, reason: unknown) {
    const why = typeof reason === "string" ? reason.trim().slice(0, 300) : "";
    if (!why) throw new PrescriptionError("Escribe por qué se anula.");
    const rx = await prisma.prescription.findFirst({ where: { id, clinicId: actor.clinicId }, select: { id: true, number: true, doctorId: true, patientId: true, documentId: true, voidedAt: true } });
    if (!rx) throw new PrescriptionError("Receta no encontrada.", 404);
    if (rx.doctorId !== actor.userId && actor.role !== "ADMIN") throw new PrescriptionError("Solo quien la emitió o administración puede anularla.", 403);
    if (rx.voidedAt) throw new PrescriptionError("La receta ya estaba anulada.", 409);
    const updated = await prisma.prescription.updateMany({ where: { id: rx.id, voidedAt: null }, data: { voidedAt: new Date(), voidedById: actor.userId, voidReason: why } });
    if (!updated.count) throw new PrescriptionError("La receta ya estaba anulada.", 409);
    if (rx.documentId) {
      await prisma.patientDocument.updateMany({ where: { id: rx.documentId, clinicId: actor.clinicId }, data: { status: "VOIDED", portalVisible: false, title: `Receta N.º ${rx.number} (anulada)` } });
    }
    await AuditService.record({
      clinicId: actor.clinicId,
      actorId: actor.userId,
      module: "ficha",
      action: "prescription_voided",
      entityType: "patient",
      entityId: rx.patientId,
      summary: `Anuló la receta N.º ${rx.number}: ${why}`,
    });
    return { ok: true };
  },
};
