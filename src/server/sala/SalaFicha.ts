/**
 * Rediseño fase 4 · La ficha que se ve en la sala. Reutiliza la consulta de siempre (ConsultationsService): mismo
 * cifrado, mismo historial de cambios y misma marca de cierre. El autor es el dueño del PIN, no la cuenta abierta.
 * En modo limitado no sale nada del historial: ni valores anteriores, ni notas, ni enfermedades.
 */
import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import type { AttentionTypeDef } from "@/lib/clinical/attentionTypes";
import { SALA_TYPES, SESSION_KEY, isSalaType, missingToClose, shortSession, type Values } from "@/lib/sala-kine/ficha";
import { BLOCK_SYSTEM, ConsultationsService } from "@/server/consultations/ConsultationsService";
import { currentVersion } from "@/server/clinical/ClinicalVersions";
import { patientAllergies, writeBackground } from "@/server/clinical/patientBackground";
import type { AlertKey } from "@/lib/clinical/background";
import { ClinicalHistoryService } from "@/server/clinical/ClinicalHistoryService";
import { ConsentRequestService } from "@/server/consents/ConsentRequestService";
import { decryptField } from "@/server/security/fieldCrypto";
import { SalaAccess, SalaError, personName, type SalaGrant } from "./SalaAccess";

const snapshotOf = (v: unknown) => (v && typeof v === "object" ? (v as AttentionTypeDef) : null);

function ageOf(birth: Date | null) {
  if (!birth) return null;
  const [y, m, d] = chileDateString(new Date()).split("-").map(Number);
  const age = y - birth.getUTCFullYear() - (m < birth.getUTCMonth() + 1 || (m === birth.getUTCMonth() + 1 && d < birth.getUTCDate()) ? 1 : 0);
  return age >= 0 && age < 130 ? age : null;
}

async function visitsOf(clinicId: string, appointmentId: string) {
  const visits = await prisma.clinicalVisit.findMany({
    where: { clinicId, appointmentId },
    orderBy: { startedAt: "desc" },
    select: { id: true, doctorId: true, startedAt: true, closedAt: true, attentionTypeKey: true, attentionSnapshot: true, doctor: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } }, observations: { where: { codeSystem: BLOCK_SYSTEM }, select: { code: true, valueString: true, status: true } } },
  });
  const finals = new Set((await prisma.observation.findMany({ where: { clinicalVisitId: { in: visits.map((v) => v.id) }, status: { not: "PRELIMINARY" } }, select: { clinicalVisitId: true }, distinct: ["clinicalVisitId"] })).map((o) => o.clinicalVisitId));
  return { open: visits.find((v) => !finals.has(v.id)) ?? null, closed: visits.find((v) => finals.has(v.id)) ?? null };
}

const valuesOf = (rows: Array<{ code: string; valueString: string | null }>): Values => Object.fromEntries(rows.filter((r) => r.valueString).map((r) => [r.code, decryptField(r.valueString!)]));

/** Última atención cerrada con campos de kinesiología, completa (no mezcla valores de sesiones distintas). */
async function previousOf(clinicId: string, patientId: string, appointmentId: string) {
  const last = await prisma.clinicalVisit.findFirst({
    where: { clinicId, patientId, NOT: { appointmentId }, attentionTypeKey: { startsWith: "kinesiologia." }, observations: { some: { status: "FINAL", codeSystem: BLOCK_SYSTEM } } },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true, attentionTypeKey: true, observations: { where: { status: "FINAL", codeSystem: BLOCK_SYSTEM }, select: { code: true, valueString: true } } },
  });
  return last ? { at: last.startedAt.toISOString(), typeKey: last.attentionTypeKey, values: valuesOf(last.observations) } : null;
}

/** Sus alergias salen del mismo lugar que en la consulta. No poder leerlas se dice: no es lo mismo que no tener. */
const UNREADABLE = "No pudimos leerlas. Pregúntale y avísale a administración.";
async function alertsOf(clinicId: string, patientId: string) {
  const [allergies, row] = await Promise.all([
    patientAllergies(clinicId, patientId),
    prisma.patientBackground.findFirst({ where: { patientId, clinicId }, select: { data: true } }),
  ]);
  let contraindications = "";
  try {
    contraindications = row ? ((JSON.parse(decryptField(row.data)) as Record<string, string>).contraindications ?? "") : "";
  } catch {
    contraindications = UNREADABLE;
  }
  return { allergies: allergies.status === "unreadable" ? UNREADABLE : allergies.text, contraindications };
}

function assertTypeAllowed(grant: SalaGrant, key: string) {
  if (!isSalaType(key)) throw new SalaError("Ese tipo de atención no se hace en la sala.");
  if (grant.mode === "limited" && key !== SESSION_KEY) throw new SalaError("Sin autorización solo puedes registrar la sesión de hoy.", 403);
}

/** Sin autorización no se ve ni se sigue lo que otra persona ya empezó a escribir. */
function assertOwnDraft(grant: SalaGrant, open: { doctorId: string } | null) {
  if (grant.mode === "limited" && open && open.doctorId !== grant.professional.id) throw new SalaError("Otra persona ya empezó esta sesión. Para seguirla necesitas una autorización.", 403);
}

export const SalaFicha = {
  async read(clinicId: string, grant: SalaGrant) {
    const [patient, appt, { open, closed }, alerts] = await Promise.all([
      prisma.patient.findFirstOrThrow({ where: { id: grant.patientId, clinicId }, select: { firstName: true, lastName: true, birthDate: true } }),
      prisma.appointment.findFirstOrThrow({ where: { id: grant.appointmentId, clinicId }, select: { startAt: true, attentionTypeKey: true, doctorId: true } }),
      visitsOf(clinicId, grant.appointmentId),
      alertsOf(clinicId, grant.patientId),
    ]);
    assertOwnDraft(grant, open);
    const limited = grant.mode === "limited";
    const head = {
      mode: grant.mode,
      appointmentId: grant.appointmentId,
      professional: { id: grant.professional.id, name: grant.professional.name },
      patient: { name: `${patient.firstName} ${patient.lastName}`.trim(), age: ageOf(patient.birthDate) },
      startAt: appt.startAt.toISOString(),
      alerts,
      // Sin autorización no se tocan los antecedentes; lo que no se pudo leer no se pisa desde aquí.
      canNote: { allergies: !limited && alerts.allergies !== UNREADABLE, contraindications: !limited && alerts.contraindications !== UNREADABLE },
    };
    if (!open && closed) {
      if (limited) throw new SalaError("Esta sesión ya está cerrada.", 409);
      const addenda = await prisma.clinicalAddendum.findMany({ where: { clinicId, visitId: closed.id }, orderBy: { createdAt: "asc" }, select: { id: true, text: true, createdAt: true, authorId: true } });
      const authors = await prisma.user.findMany({ where: { id: { in: addenda.map((a) => a.authorId) } }, select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } });
      return {
        ...head,
        state: "closed" as const,
        type: snapshotOf(closed.attentionSnapshot),
        values: valuesOf(closed.observations.filter((o) => o.status === "FINAL")),
        author: personName(closed.doctor),
        closedAt: closed.closedAt?.toISOString() ?? null,
        corrections: addenda.map((a) => ({ id: a.id, text: decryptField(a.text), at: a.createdAt.toISOString(), author: personName(authors.find((u) => u.id === a.authorId)) })),
      };
    }
    const previous = limited ? null : await previousOf(clinicId, grant.patientId, grant.appointmentId);
    if (open) {
      return {
        ...head,
        state: "open" as const,
        type: snapshotOf(open.attentionSnapshot),
        values: valuesOf(open.observations),
        startedAt: open.startedAt.toISOString(),
        version: await currentVersion("consultation", open.id),
        previous,
      };
    }
    const suggested = limited ? SESSION_KEY : isSalaType(appt.attentionTypeKey) ? appt.attentionTypeKey : previous ? SESSION_KEY : "kinesiologia.evaluacion";
    const [consent, missing] = await Promise.all([
      prisma.patientConsent.findFirst({ where: { clinicId, patientId: grant.patientId, scope: "ATTENTION", revokedAt: null }, select: { id: true } }),
      ConsentRequestService.missingForStart(clinicId, grant.appointmentId, suggested),
    ]);
    return { ...head, state: "new" as const, types: limited ? SALA_TYPES.filter((t) => t.key === SESSION_KEY) : [...SALA_TYPES], suggested, needsConsent: !consent, missingConsents: missing, previous };
  },

  async start(clinicId: string, grant: SalaGrant, input: { typeKey: string; signerName?: string | null }) {
    assertTypeAllowed(grant, input.typeKey);
    const { open, closed } = await visitsOf(clinicId, grant.appointmentId);
    assertOwnDraft(grant, open);
    if (closed && !open) throw new SalaError("Esta sesión ya está cerrada. Agrega una corrección.", 409);
    await ConsultationsService.start({
      clinicId,
      appointmentId: grant.appointmentId,
      doctorId: grant.professional.id,
      replacement: grant.replacementId !== null,
      authorId: grant.professional.id,
      input: { attentionTypeKey: input.typeKey, consent: input.signerName ? { signerName: input.signerName } : null },
      prepare: shortSession,
    });
  },

  async save(clinicId: string, grant: SalaGrant, input: { values: Values; baseVersion?: number | null }) {
    const { open } = await visitsOf(clinicId, grant.appointmentId);
    if (!open) throw new SalaError("La sesión no está abierta.", 409);
    assertOwnDraft(grant, open);
    return ConsultationsService.saveDraft({ clinicId, appointmentId: grant.appointmentId, doctorId: grant.professional.id, replacement: grant.replacementId !== null, draft: { sections: {}, vitals: {}, blocks: input.values }, baseVersion: input.baseVersion });
  },

  /** Cierra con lo que ya está guardado más lo último escrito. Lo obligatorio se revisa aquí, no solo en la pantalla. */
  async close(clinicId: string, grant: SalaGrant, input: { values: Values; baseVersion?: number | null }) {
    // Guardar primero revisa que nadie más haya editado y no pierde nada si falta un dato.
    if (Object.keys(input.values).length) await this.save(clinicId, grant, input);
    const { open } = await visitsOf(clinicId, grant.appointmentId);
    if (!open) throw new SalaError("La sesión no está abierta.", 409);
    assertOwnDraft(grant, open);
    const values = valuesOf(open.observations);
    if (open.attentionTypeKey === SESSION_KEY) {
      const missing = missingToClose(values);
      if (missing.length) throw new SalaError(`Falta: ${missing.join(", ")}.`);
    } else if (!Object.keys(values).length) throw new SalaError("Escribe algo en la ficha antes de cerrarla.");
    await ConsultationsService.close({
      clinicId,
      appointmentId: grant.appointmentId,
      doctorId: grant.professional.id,
      replacement: grant.replacementId !== null,
      authorId: grant.professional.id,
      input: { draft: { sections: {}, vitals: {}, blocks: {} }, outcome: "COMPLETED", followUp: null, charge: null },
    });
    await SalaAccess.finish(grant.replacementId);
  },

  /** Alergias y contraindicaciones, en el momento en que se preguntan. Quedan en sus antecedentes de siempre. */
  async note(clinicId: string, grant: SalaGrant, input: { key: AlertKey; text: string }) {
    if (grant.mode === "limited") throw new SalaError("Sin autorización solo puedes registrar la sesión de hoy.", 403);
    if ((await alertsOf(clinicId, grant.patientId))[input.key] === UNREADABLE) throw new SalaError(UNREADABLE, 409);
    await writeBackground({ clinicId, patientId: grant.patientId, authorId: grant.professional.id, changes: { [input.key]: input.text } });
  },

  async correct(clinicId: string, grant: SalaGrant, text: string) {
    const { open, closed } = await visitsOf(clinicId, grant.appointmentId);
    if (grant.mode === "limited" || open || !closed) throw new SalaError("Solo se corrige una sesión cerrada.", 409);
    return ClinicalHistoryService.addAddendum({ clinicId, visitId: closed.id, authorId: grant.professional.id, text });
  },
};

export type SalaFichaView = Awaited<ReturnType<typeof SalaFicha.read>>;
