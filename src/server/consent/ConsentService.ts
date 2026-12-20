import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeId } from "@/lib/normalize";
import { parseChannelConsent } from "@/lib/crm/contacts";
import { ALL_CHANNELS, defaultConsentSections, validateConsentSections, type ConsentChannels, type ConsentOrigin, type ConsentSection } from "@/lib/consent/consent";
import { AuditService } from "@/server/audit/AuditService";

export class ConsentError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "ConsentError";
  }
}

/** 2.6 · Texto vigente de la sede (o la plantilla de Zensya, version 0). */
export async function activeConsent(clinicId: string): Promise<{ version: number; sections: ConsentSection[]; clinicName: string; createdAt: Date | null }> {
  const [clinic, row] = await Promise.all([
    prisma.clinic.findUnique({ where: { id: clinicId }, select: { name: true } }),
    prisma.consentTemplate.findFirst({ where: { clinicId }, orderBy: { version: "desc" } }),
  ]);
  const clinicName = clinic?.name ?? "la clínica";
  if (!row) return { version: 0, sections: defaultConsentSections(clinicName), clinicName, createdAt: null };
  const parsed = validateConsentSections(row.sections);
  return { version: row.version, sections: parsed.ok ? parsed.sections : defaultConsentSections(clinicName), clinicName, createdAt: row.createdAt };
}

/** Publica una version nueva (solo ADMIN). Las aceptaciones anteriores quedan con su version. */
export async function publishConsent(clinicId: string, userId: string, sections: unknown) {
  const parsed = validateConsentSections(sections);
  if (!parsed.ok) throw new ConsentError(parsed.error);
  const current = await activeConsent(clinicId);
  const row = await prisma.consentTemplate.create({
    data: { clinicId, version: current.version + 1, sections: parsed.sections as unknown as Prisma.InputJsonValue, createdByUserId: userId },
  });
  await AuditService.record({
    clinicId,
    actorId: userId,
    module: "configuracion",
    action: "consent_template_published",
    entityType: "consent_template",
    entityId: row.id,
    summary: `Publicó la versión ${row.version} del consentimiento`,
  });
  return row;
}

type AcceptInput = {
  clinicId: string;
  origin: ConsentOrigin;
  accepted: boolean;
  marketing: boolean;
  channels?: ConsentChannels;
  recordedByUserId?: string | null;
  ip?: string | null;
};

/**
 * Registra la respuesta de un paciente y la deja en su ficha.
 * `onlyIfMissing`: formularios publicos (reserva) sobre un paciente que ya existia: la respuesta queda como evidencia,
 * pero solo cambia la ficha si no tenia consentimiento registrado, y nunca activa publicidad.
 */
export async function recordPatientConsent(input: AcceptInput & { patientId: string; onlyIfMissing?: boolean }) {
  const patient = await prisma.patient.findFirst({
    where: { id: input.patientId, clinicId: input.clinicId },
    select: { id: true, consentAcceptedAt: true, channelConsent: true, communicationsConsent: true },
  });
  if (!patient) throw new ConsentError("Paciente no encontrado.", 404);
  const { version } = await activeConsent(input.clinicId);
  const channels = input.accepted ? input.channels ?? ALL_CHANNELS : { whatsapp: false, email: false, surveys: false };
  const apply = !input.onlyIfMissing || !patient.consentAcceptedAt;
  const now = new Date();
  await prisma.consentAcceptance.create({
    data: {
      clinicId: input.clinicId,
      patientId: patient.id,
      version,
      origin: input.origin,
      accepted: input.accepted,
      channels: channels as unknown as Prisma.InputJsonValue,
      marketing: input.marketing,
      applied: apply,
      recordedByUserId: input.recordedByUserId ?? null,
      ip: input.ip ?? null,
    },
  });
  if (!apply) return { applied: false, version };
  const channelConsent = { ...parseChannelConsent(patient.channelConsent), whatsapp: channels.whatsapp, email: channels.email };
  const marketing = input.onlyIfMissing && patient.consentAcceptedAt ? patient.communicationsConsent : input.marketing;
  await prisma.patient.update({
    where: { id: patient.id },
    data: input.accepted
      ? {
          consentVersion: version,
          consentAcceptedAt: now,
          consentOrigin: input.origin,
          surveysConsent: channels.surveys,
          channelConsent: channelConsent as unknown as Prisma.InputJsonValue,
          communicationsConsent: marketing,
          communicationsConsentAt: now,
        }
      : {
          // No acepta: queda registrado y no se le envia nada que no sea transaccional por correo.
          consentVersion: null,
          consentAcceptedAt: null,
          consentOrigin: input.origin,
          communicationsConsent: false,
          communicationsConsentAt: now,
        },
  });
  return { applied: true, version };
}

/** Reserva online, lista de espera y sesiones grupales: el paciente se identifica por RUN. */
export async function recordPublicBookingConsent(input: { clinicId: string; run: string; marketing: boolean; ip?: string | null }) {
  const patient = await prisma.patient.findFirst({ where: { clinicId: input.clinicId, runNormalized: normalizeId(input.run) }, select: { id: true, createdAt: true } });
  if (!patient) return null;
  // Recién creado por este formulario: la respuesta se aplica completa. Si ya existía, queda como evidencia.
  const createdNow = Date.now() - patient.createdAt.getTime() < 5 * 60_000;
  return recordPatientConsent({
    clinicId: input.clinicId,
    patientId: patient.id,
    origin: "booking",
    accepted: true,
    marketing: input.marketing,
    onlyIfMissing: !createdNow,
    ip: input.ip ?? null,
  });
}

/** «Mis avisos» del portal: el paciente apaga o enciende WhatsApp, correo, encuestas o publicidad por separado. */
export async function updateNoticePreferences(input: { clinicId: string; patientId: string; prefs: Partial<ConsentChannels & { marketing: boolean }>; ip?: string | null }) {
  const patient = await prisma.patient.findFirst({
    where: { id: input.patientId, clinicId: input.clinicId },
    select: { id: true, channelConsent: true, surveysConsent: true, communicationsConsent: true, consentAcceptedAt: true },
  });
  if (!patient) throw new ConsentError("Paciente no encontrado.", 404);
  const current = parseChannelConsent(patient.channelConsent);
  const next = {
    whatsapp: input.prefs.whatsapp ?? current.whatsapp !== false,
    email: input.prefs.email ?? current.email !== false,
    surveys: input.prefs.surveys ?? patient.surveysConsent !== false,
  };
  const marketing = input.prefs.marketing ?? patient.communicationsConsent === true;
  const { version } = await activeConsent(input.clinicId);
  const now = new Date();
  await prisma.consentAcceptance.create({
    data: { clinicId: input.clinicId, patientId: patient.id, version, origin: "portal", accepted: true, channels: next as unknown as Prisma.InputJsonValue, marketing, ip: input.ip ?? null },
  });
  await prisma.patient.update({
    where: { id: patient.id },
    data: {
      channelConsent: { ...current, whatsapp: next.whatsapp, email: next.email } as unknown as Prisma.InputJsonValue,
      surveysConsent: next.surveys,
      communicationsConsent: marketing,
      communicationsConsentAt: now,
      // Usar el portal y guardar preferencias cuenta como aceptar el consentimiento vigente.
      ...(patient.consentAcceptedAt ? {} : { consentVersion: version, consentAcceptedAt: now, consentOrigin: "portal" }),
    },
  });
  return { ...next, marketing };
}

export async function noticePreferences(clinicId: string, patientId: string) {
  const p = await prisma.patient.findFirst({
    where: { id: patientId, clinicId },
    select: { channelConsent: true, surveysConsent: true, communicationsConsent: true, consentVersion: true, consentAcceptedAt: true, consentOrigin: true },
  });
  if (!p) throw new ConsentError("Paciente no encontrado.", 404);
  const ch = parseChannelConsent(p.channelConsent);
  return {
    whatsapp: ch.whatsapp !== false,
    email: ch.email !== false,
    surveys: p.surveysConsent !== false,
    marketing: p.communicationsConsent === true,
    consentVersion: p.consentVersion,
    consentAcceptedAt: p.consentAcceptedAt?.toISOString() ?? null,
    consentOrigin: p.consentOrigin,
  };
}
