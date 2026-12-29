import { visitReason } from "@/lib/agenda/visitNote";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { aiConnected } from "@/server/ai";
import { AuditService } from "@/server/audit/AuditService";
import { AppointmentsService } from "@/server/appointments/AppointmentsService";
import { AppointmentAutomationService } from "@/server/automations/AppointmentAutomationService";
import { publish } from "@/server/realtime/bus";
import { TreatmentPlansService } from "@/server/treatment-plans/TreatmentPlansService";
import { ConsentRequestService } from "@/server/consents/ConsentRequestService";
import { AttentionTypesService } from "@/server/clinical/AttentionTypesService";
import { decryptField, encryptField } from "@/server/security/fieldCrypto";
import { ensureClinicalKeyReady } from "@/server/security/clinicalCanary";
import { ClinicalConflictError, VisitClosedError, assertNoConflict, currentVersion, diffValues, recordVersion, type FieldDiff } from "@/server/clinical/ClinicalVersions";
import { BLANK_VISIT, CLOSED_VISIT, NO_SHOW_VISIT } from "@/server/clinical/visitState";
import { imageBytes } from "@/server/documents/PatientDocumentsService";
import { chileDateString } from "@/lib/chileTime";
import { NOTE_FORMATS, fieldIdsOf, suggestType, type AttentionTypeDef } from "@/lib/clinical/attentionTypes";
import { carryOver } from "@/lib/clinical/changeType";
import { ATTENTION_CONSENT_TEXT } from "@/lib/clinical/consentText";
import type { Closure } from "@/lib/clinical/closure";
import { AUTHOR_AREA, ReservedNoteError, reservedFor } from "@/server/clinical/CareAccess";
import { patientAllergies, writeBackground } from "@/server/clinical/patientBackground";
import { PrescriptionsService } from "@/server/prescriptions/PrescriptionsService";
import { attentionCopy, copyPatient, folioOf, handwrittenRx } from "@/lib/clinical/attentionCopy";
import { measureProblems, readVital, vitalProblems } from "@/lib/clinical/vitals";
import type {
  ConsultationBootstrap,
  ConsultationClosureInput,
  ConsultationClosureResult,
  ConsultationDraft,
  ConsultationHistory,
  ConsultationSectionKey,
  ConsultationStartInput,
  ConsultationVitalKey,
  PatientBackgroundData,
  PreviousFieldValue,
  ConsultationVitalReading,
  ConsultationVisit,
} from "@/domain/consultations/entities/Consultation";
import {
  CONSULTATION_SECTIONS,
  CONSULTATION_SECTION_SYSTEM,
  CONSULTATION_VITALS,
  ENCOUNTER_OUTCOME_CODE,
  ENCOUNTER_OUTCOME_LABEL,
  LOINC_SYSTEM,
  OBSERVATION_CATEGORY_SYSTEM,
  VITAL_SIGNS_CATEGORY,
  isConsultationSectionKey,
  isConsultationVitalKey,
  sectionKeyFromCode,
  vitalKeyFromCode,
} from "@/domain/consultations/entities/ConsultationCodes";

const SECTION_TEXT_MAX = 8000;

/** Campos del tipo de atencion y de la nota. code = id del campo, valueString cifrado. */
export const BLOCK_SYSTEM = "urn:zensya:block";

/** Filas a revisar para el "antes" de cada campo de los tipos de atencion. */
const FIELDS_LOOKBACK_ROWS = 400;

const EMPTY_BACKGROUND: PatientBackgroundData = { allergies: "", diseases: "", medications: "", surgeries: "", updatedAt: null };

const readSnapshot = (value: unknown) => (value && typeof value === "object" ? (value as AttentionTypeDef) : null);

/** Cuantas consultas previas se traen para la linea de tiempo lateral. */
const TIMELINE_SIZE = 8;

/**
 * Filas de Observation a revisar para reconstruir el ultimo valor de cada signo
 * vital. Con ~10 codigos por consulta, esto cubre alrededor de una decena de
 * atenciones anteriores, mas que suficiente para la comparativa que se muestra.
 */
const VITALS_LOOKBACK_ROWS = 160;

type ServiceScope = {
  clinicId: string;
  /** Presente solo cuando el rol es DOCTOR: acota la cita a las suyas. */
  doctorId?: string | null;
  /** Solo la sala de kinesiología, que ya revisó un reemplazo autorizado (SalaAccess): la cita puede ser de otra persona. */
  replacement?: boolean;
};

type Reserved = Awaited<ReturnType<typeof reservedFor>>;

type SignScope = ServiceScope & {
  appointmentId: string;
  doctorId: string;
  authorId: string;
  input: ConsultationClosureInput;
  /** Versión que tenía la pantalla: si otra persona escribió después, no se firma. */
  baseVersion?: number | null;
};

type OpenVisit = { id: string; doctorId: string; startedAt: Date; attentionTypeKey: string | null; attentionSnapshot: unknown; closureDraft: string | null; /** Ya hay algo escrito. */ written: boolean; blank: boolean };

type ResolvedAppointment = Prisma.AppointmentGetPayload<{ include: typeof appointmentInclude }>;

const appointmentInclude = {
  patient: true,
  // Solo datos publicos del doctor: nunca permisos, rol ni credenciales.
  doctor: {
    select: {
      id: true,
      email: true,
      profile: true,
      doctorProfile: { select: { rut: true, specialty: true, profession: { select: { name: true, slug: true } } } },
    },
  },
  clinic: { select: { name: true } },
  box: true,
  treatment: { select: { name: true } },
  treatmentPlan: {
    select: { id: true, name: true, _count: { select: { appointments: true } } },
  },
  paymentHistory: {
    include: { patientTreatment: { include: { treatment: true } } },
  },
} satisfies Prisma.AppointmentInclude;

function toNumber(value: { toString(): string } | number) {
  return Number(typeof value === "number" ? value : value.toString());
}

function fullName(parts: Array<string | null | undefined>) {
  return parts.filter(Boolean).join(" ").trim();
}

function ageFromBirthDate(birthDate: Date | null) {
  if (!birthDate) return null;
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDelta = today.getMonth() - birthDate.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && today.getDate() < birthDate.getDate())) {
    age -= 1;
  }
  return age >= 0 && age < 130 ? age : null;
}

function doctorLabel(doctor: {
  email?: string | null;
  profile?: { firstName: string | null; lastName: string | null } | null;
}) {
  return (
    fullName([doctor.profile?.firstName, doctor.profile?.lastName]) || doctor.email || "Profesional"
  );
}

/** Un valor imposible no se firma: primero se corrige o se borra. */
function assertPossible(draft: ConsultationDraft, type: AttentionTypeDef | null) {
  const [bad] = [...vitalProblems(draft.vitals), ...measureProblems(type, draft.blocks)];
  if (bad) throw new Error(`No se puede firmar. ${bad.label}: ${bad.problem}`);
}

/** La firma dibujada va dentro de la copia: si después la cambian o la borran, lo firmado queda igual. */
async function signatureImage(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  const bytes = await imageBytes(url);
  // Si no se pudo bajar, o pesa tanto que repetirla en cada atención llenaría la base, queda su dirección.
  if (!bytes || bytes.length > 200 * 1024) return url;
  return `data:image/${bytes[0] === 0x89 ? "png" : "jpeg"};base64,${bytes.toString("base64")}`;
}

function readClosure(value: string | null): Partial<Closure> | null {
  if (!value) return null;
  try {
    return JSON.parse(decryptField(value)) as Partial<Closure>;
  } catch {
    return null;
  }
}

/** Recorta y normaliza un texto de seccion; "" significa borrar la seccion. */
function normalizeSectionValue(value: string) {
  return value.trim().slice(0, SECTION_TEXT_MAX);
}

export class ConsultationsService {
  // ---------------------------------------------------------------- lectura

  /** Todo lo que la consola necesita para abrirse, en una sola ida al servidor. */
  static async bootstrap(
    scope: ServiceScope & { appointmentId: string; /** Quien mira: decide qué notas de salud mental puede leer. */ viewerId: string }
  ): Promise<ConsultationBootstrap> {
    const appointment = await this.resolveAppointment(scope);
    const patientId = appointment.patientId;
    const reserved = await reservedFor({ clinicId: scope.clinicId, userId: scope.viewerId }, patientId);
    // La atención completa es reservada: no se abre a medias.
    const area = reserved({ doctorId: appointment.doctorId, doctor: appointment.doctor });
    if (area) throw new ReservedNoteError(area);
    const open = await this.findOpenVisit(scope.clinicId, appointment.id);
    // Una atención sin cita que nunca se empezó a escribir parte de cero: tipo de atención y consentimiento.
    const visit = open?.blank ? null : open;

    const [draft, history, treatments, boxes, attentionList, backgroundRow, consentRow, lastTyped, allergies, prescriptions, signed] = await Promise.all([
      visit
        ? this.readDraft(visit.id)
        : Promise.resolve<ConsultationDraft>({ sections: {}, vitals: {} }),
      this.buildHistory({
        clinicId: scope.clinicId,
        patientId,
        appointmentId: appointment.id,
        currentVisitId: visit?.id ?? null,
        reserved,
      }),
      prisma.treatment.findMany({ where: { clinicId: scope.clinicId, isActive: true }, orderBy: { name: "asc" } }),
      prisma.box.findMany({
        where: { clinicId: scope.clinicId, isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      }),
      AttentionTypesService.listFor({ clinicId: scope.clinicId, userId: appointment.doctorId }),
      prisma.patientBackground.findUnique({ where: { patientId } }),
      prisma.patientConsent.findFirst({
        where: { clinicId: scope.clinicId, patientId, scope: "ATTENTION", revokedAt: null },
        orderBy: { grantedAt: "desc" },
        select: { id: true, signerName: true, grantedAt: true },
      }),
      prisma.clinicalVisit.findFirst({
        where: { clinicId: scope.clinicId, patientId, attentionTypeKey: { not: null }, NOT: NO_SHOW_VISIT, ...(visit ? { id: { not: visit.id } } : {}) },
        orderBy: { startedAt: "desc" },
        select: { attentionTypeKey: true },
      }),
      patientAllergies(scope.clinicId, patientId),
      PrescriptionsService.forAppointment(scope.clinicId, appointment.id),
      this.signedVisits(scope.clinicId, appointment.id),
    ]);
    const previousFields = await this.previousFieldValues(scope.clinicId, patientId, visit?.id ?? null, reserved);

    const background = this.readBackground(backgroundRow?.data, backgroundRow?.updatedAt ?? null, history);
    // Las alergias salen de un solo lugar, igual que en la receta y en el documento.
    background.allergies = allergies.text;

    // Lo que pone el sistema se guarda recién con el primer cambio: abrir la consulta no escribe nada.
    const prefilled: ConsultationSectionKey[] = [];
    const prefill = (key: ConsultationSectionKey, value: string | null | undefined) => {
      if (draft.sections[key] || !value) return;
      draft.sections[key] = value;
      prefilled.push(key);
    };

    // El motivo que se escribió al agendar llega puesto, sin las notas que deja la app.
    prefill("chiefComplaint", visitReason(appointment.notes));

    // Alergias y farmacos se arrastran solo si hoy todavia no se escribio nada:
    // el profesional siempre puede sobrescribirlos.
    prefill("allergies", allergies.text);
    prefill("currentMedication", background.medications || history.carriedMedication);

    const visibleTypes = attentionList.types.filter((type) => !type.hidden);
    const selected = visit ? readSnapshot(visit.attentionSnapshot) : null;
    const aiSettings = await prisma.clinicSettings.findUnique({ where: { clinicId: scope.clinicId }, select: { clinicalAiEnabled: true } });

    return {
      clinicalAi: { enabled: aiSettings?.clinicalAiEnabled === true && aiConnected() },
      appointment: this.serializeAppointment(appointment),
      patient: {
        id: appointment.patient.id,
        firstName: appointment.patient.firstName,
        lastName: appointment.patient.lastName,
        secondLastName: appointment.patient.secondLastName,
        fullName: fullName([
          appointment.patient.firstName,
          appointment.patient.lastName,
          appointment.patient.secondLastName,
        ]),
        run: appointment.patient.run,
        birthDate: appointment.patient.birthDate?.toISOString() ?? null,
        age: ageFromBirthDate(appointment.patient.birthDate),
        gender: appointment.patient.gender,
        email: appointment.patient.email,
        phone: appointment.patient.phone,
        address: appointment.patient.address,
        city: appointment.patient.city,
        emergencyContactName: appointment.patient.emergencyContactName,
        emergencyContactPhone: appointment.patient.emergencyContactPhone,
        occupation: appointment.patient.occupation,
        healthInsurance: appointment.patient.healthInsurance,
        legalGuardianName: appointment.patient.legalGuardianName,
        legalGuardianRun: appointment.patient.legalGuardianRun,
        createdAt: appointment.patient.createdAt.toISOString(),
      },
      visit: visit
        ? { id: visit.id, startedAt: visit.startedAt.toISOString(), isClosed: false }
        : null,
      draft,
      prefilled,
      version: visit ? await currentVersion("consultation", visit.id) : 0,
      closure: readClosure(visit?.closureDraft ?? null),
      history,
      catalog: {
        treatments: treatments.map((item) => ({
          id: item.id,
          name: item.name,
          price: toNumber(item.price),
        })),
        boxes,
      },
      attention: {
        specialty: attentionList.specialty,
        types: attentionList.types,
        selected,
        preselectedKey: appointment.attentionTypeKey ?? null,
        suggestedKey: suggestType(visibleTypes, {
          preselected: appointment.attentionTypeKey,
          previousVisits: history.totalVisits - (visit ? 1 : 0),
          lastTypeKey: lastTyped?.attentionTypeKey ?? null,
          specialty: attentionList.specialty,
        }),
      },
      background,
      allergies,
      prescriptions,
      signed,
      previousFields,
      consent: consentRow
        ? { id: consentRow.id, signerName: consentRow.signerName, grantedAt: consentRow.grantedAt.toISOString() }
        : null,
    };
  }

  /** Guarda los antecedentes generales del paciente (cifrados). Se ven en todas sus fichas. */
  static async saveBackground(
    scope: ServiceScope & { appointmentId: string; authorId: string; data: Omit<PatientBackgroundData, "updatedAt"> }
  ): Promise<{ patientId: string; updatedAt: string }> {
    const appointment = await this.resolveAppointment(scope);
    // Una pantalla que no manda las contraindicaciones no las borra.
    const row = await writeBackground({ clinicId: scope.clinicId, patientId: appointment.patientId, authorId: scope.authorId, changes: scope.data });
    return { patientId: appointment.patientId, updatedAt: row.updatedAt.toISOString() };
  }

  /** Paciente de una cita, para el registro de accesos. */
  static async patientIdOf(scope: ServiceScope & { appointmentId: string }) {
    const row = await prisma.appointment.findFirst({
      where: { id: scope.appointmentId, clinicId: scope.clinicId, doctorId: scope.doctorId ?? undefined },
      select: { patientId: true },
    });
    if (!row) throw new Error("Cita no encontrada.");
    return row.patientId;
  }

  // --------------------------------------------------------------- escritura

  /** Abre el encuentro, o devuelve el ya abierto si el profesional vuelve a entrar. */
  static async start(
    scope: ServiceScope & {
      appointmentId: string;
      doctorId: string;
      authorId: string;
      input: ConsultationStartInput;
      /** La sala usa una versión corta de la ficha: ajusta la estructura antes de copiarla a la atención. */
      prepare?: (type: AttentionTypeDef) => AttentionTypeDef;
    }
  ): Promise<ConsultationVisit & { patientId: string }> {
    const appointment = await this.resolveAppointment(scope);

    if (appointment.status === "CANCELLED") {
      throw new Error("La cita está cancelada: no se puede iniciar la consulta.");
    }

    const existing = await this.findOpenVisit(scope.clinicId, appointment.id);
    if (existing && !existing.blank) {
      return { id: existing.id, startedAt: existing.startedAt.toISOString(), isClosed: false, patientId: appointment.patientId };
    }

    const resolved = await AttentionTypesService.resolve({
      clinicId: scope.clinicId,
      userId: appointment.doctorId,
      key: scope.input.attentionTypeKey,
    });
    const type = resolved && scope.prepare ? scope.prepare(resolved) : resolved;
    if (!type) throw new Error("Elige un tipo de atención válido.");

    // PA04: los consentimientos que pide el tratamiento o el tipo de atención deben estar firmados antes de iniciar.
    const missingConsents = await ConsentRequestService.missingForStart(scope.clinicId, appointment.id, type.key);
    if (missingConsents.length) throw new Error(`Falta firmar el consentimiento: ${missingConsents.join(", ")}.`);

    // Ley 20.584: la atencion queda respaldada por un consentimiento informado guardado en el sistema.
    const consent = await prisma.patientConsent.findFirst({
      where: { clinicId: scope.clinicId, patientId: appointment.patientId, scope: "ATTENTION", revokedAt: null },
      select: { id: true },
    });
    if (!consent) {
      const signerName = scope.input.consent?.signerName?.trim();
      if (!signerName) throw new Error("Falta registrar el consentimiento informado del paciente.");
      await prisma.patientConsent.create({
        data: {
          clinicId: scope.clinicId,
          patientId: appointment.patientId,
          scope: "ATTENTION",
          textSnapshot: ATTENTION_CONSENT_TEXT,
          signerName: signerName.slice(0, 120),
          recordedById: scope.authorId,
        },
      });
    }

    const structure = { attentionTypeKey: type.key, attentionSnapshot: type as never, noteFormat: type.noteFormat };
    const now = new Date();
    const isToday = chileDateString(appointment.startAt) === chileDateString(now);
    const visit = existing
      ? await prisma.clinicalVisit.update({ where: { id: existing.id }, data: { ...structure, ...(isToday ? { startedAt: now } : {}) }, select: { id: true, startedAt: true } })
      : await prisma.clinicalVisit.create({
          data: { clinicId: scope.clinicId, patientId: appointment.patientId, doctorId: scope.doctorId, appointmentId: appointment.id, ...structure },
          select: { id: true, startedAt: true },
        });

    // Ya está adentro: la cita queda confirmada y todas las pantallas lo muestran «En atención». Una ficha que se
    // completa otro día no inventa una hora de llegada.
    if (appointment.status === "SCHEDULED" || (isToday && !appointment.inAttentionAt)) {
      await prisma.appointment.update({
        where: { id: appointment.id },
        data: {
          ...(appointment.status === "SCHEDULED" ? { status: "CONFIRMED" as const } : {}),
          ...(isToday ? { arrivedAt: appointment.arrivedAt ?? now, calledAt: appointment.calledAt ?? now, inAttentionAt: appointment.inAttentionAt ?? now } : {}),
        },
      });
      await publish(scope.clinicId, "waiting-room", appointment.id);
    }

    await AuditService.log(
      "consultation.start",
      scope.authorId,
      `appointment=${appointment.id}; visit=${visit.id}; patient=${appointment.patientId}; type=${type.key}`
    );

    return { id: visit.id, startedAt: visit.startedAt.toISOString(), isClosed: false, patientId: appointment.patientId };
  }

  /** Guarda el borrador. Idempotente: reemplaza el valor de cada clave enviada. */
  static async saveDraft(
    scope: ServiceScope & { appointmentId: string; doctorId: string; draft: ConsultationDraft; baseVersion?: number | null }
  ): Promise<{ savedAt: string; patientId: string; version: number }> {
    // PS09: sin la clave correcta, 503 antes de tocar nada.
    await ensureClinicalKeyReady();
    const appointment = await this.resolveAppointment(scope);
    const visit = await this.findOpenVisit(scope.clinicId, appointment.id);

    if (!visit) {
      if ((await this.signedVisits(scope.clinicId, appointment.id)).length) throw new VisitClosedError();
      throw new Error("La consulta no está iniciada.");
    }

    const version = await this.persistDraft({
      clinicId: scope.clinicId,
      patientId: appointment.patientId,
      doctorId: visit.doctorId,
      visitId: visit.id,
      draft: scope.draft,
      type: readSnapshot(visit.attentionSnapshot),
      authorId: scope.doctorId,
      baseVersion: scope.baseVersion,
    });
    if (scope.draft.closure) await prisma.clinicalVisit.updateMany({ where: { id: visit.id, closedAt: null }, data: { closureDraft: encryptField(JSON.stringify(scope.draft.closure)) } });

    return { savedAt: new Date().toISOString(), patientId: appointment.patientId, version };
  }

  /** Cambia el tipo de una atención ya empezada. Lo escrito se conserva: lo que el nuevo no pregunta pasa a la nota. */
  static async changeType(scope: ServiceScope & { appointmentId: string; doctorId: string; key: string }): Promise<{ patientId: string; moved: string[]; version: number }> {
    await ensureClinicalKeyReady();
    const appointment = await this.resolveAppointment(scope);
    const visit = await this.findOpenVisit(scope.clinicId, appointment.id);
    if (!visit || visit.blank) {
      if ((await this.signedVisits(scope.clinicId, appointment.id)).length) throw new VisitClosedError();
      throw new Error("La consulta no está iniciada.");
    }
    const from = readSnapshot(visit.attentionSnapshot);
    const to = await AttentionTypesService.resolve({ clinicId: scope.clinicId, userId: appointment.doctorId, key: scope.key });
    if (!to) throw new Error("Elige un tipo de atención válido.");
    const missing = await ConsentRequestService.missingForStart(scope.clinicId, appointment.id, to.key);
    if (missing.length) throw new Error(`Falta firmar el consentimiento: ${missing.join(", ")}.`);

    const { draft, moved, problem } = carryOver(from, to, await this.readDraft(visit.id));
    if (problem) throw new Error(problem);
    const version = await this.persistDraft({ clinicId: scope.clinicId, patientId: appointment.patientId, doctorId: visit.doctorId, visitId: visit.id, draft, type: from, moveTo: to, authorId: scope.doctorId });
    await AuditService.log("consultation.type", scope.doctorId, `appointment=${appointment.id}; visit=${visit.id}; type=${to.key}`);
    return { patientId: appointment.patientId, moved, version };
  }

  /** Salir de una atención que se abrió por error. Solo si no se escribió ni se emitió nada. */
  static async leave(scope: ServiceScope & { appointmentId: string; doctorId: string }): Promise<{ patientId: string }> {
    const appointment = await this.resolveAppointment(scope);
    const visit = await this.findOpenVisit(scope.clinicId, appointment.id);
    if (!visit || visit.blank) return { patientId: appointment.patientId };
    const issuedAfter = { clinicId: scope.clinicId, appointmentId: appointment.id, createdAt: { gte: visit.startedAt } };
    const [prescriptions, exams, images, versions] = await Promise.all([
      prisma.prescription.count({ where: issuedAfter }),
      prisma.examOrder.count({ where: issuedAfter }),
      prisma.patientImaging.count({ where: { clinicId: scope.clinicId, clinicalVisitId: visit.id } }),
      currentVersion("consultation", visit.id),
    ]);
    if (visit.written || prescriptions || exams || images) throw new Error("Esta atención ya tiene algo escrito. Puedes salir igual: queda guardada para terminarla después.");

    const untouched = { id: visit.id, closedAt: null, observations: { none: {} } };
    // «Atender ahora» crea la cita ya con la persona adentro. Si fue un error, se va con ella: nadie queda con una
    // cita que no pidió.
    const walkIn = appointment.createdBy === scope.doctorId && appointment.inAttentionAt && appointment.inAttentionAt.getTime() <= appointment.createdAt.getTime() + 1000;
    if (walkIn && !versions) {
      await prisma.$transaction(async (tx) => {
        if ((await tx.clinicalVisit.deleteMany({ where: untouched })).count) await tx.appointment.deleteMany({ where: { id: appointment.id, clinicalVisits: { none: {} } } });
      });
    } else {
      await prisma.clinicalVisit.updateMany({ where: untouched, data: { attentionTypeKey: null, attentionSnapshot: Prisma.DbNull, noteFormat: null, closureDraft: null } });
      // Vuelve a la sala de espera, tal como estaba.
      await prisma.appointment.updateMany({
        where: { id: appointment.id, status: { in: ["SCHEDULED", "CONFIRMED"] } },
        data: { inAttentionAt: null, calledAt: null, ...(appointment.arrivedAt && appointment.arrivedAt.getTime() === appointment.inAttentionAt?.getTime() ? { arrivedAt: null } : {}) },
      });
    }
    await publish(scope.clinicId, "waiting-room", appointment.id);
    await AuditService.log("consultation.leave", scope.doctorId, `appointment=${appointment.id}; visit=${visit.id}`);
    return { patientId: appointment.patientId };
  }

  /** La persona no vino: se marca desde la entrada, sin abrir la atención. */
  static async noShow(scope: ServiceScope & { appointmentId: string; doctorId: string }): Promise<{ patientId: string }> {
    const appointment = await this.resolveAppointment(scope);
    if (appointment.status !== "SCHEDULED" && appointment.status !== "CONFIRMED") throw new Error("Esta cita ya está cerrada.");
    if (appointment.startAt.getTime() > Date.now() + 15 * 60_000) throw new Error("Todavía no es la hora de esta cita.");
    const visit = await this.findOpenVisit(scope.clinicId, appointment.id);
    if (visit && !visit.blank) {
      await this.close({ ...scope, authorId: scope.doctorId, input: { visitId: visit.id, draft: { sections: {}, vitals: {} }, followUp: null, charge: null, outcome: "NO_SHOW" } });
      return { patientId: appointment.patientId };
    }
    await prisma.appointment.update({ where: { id: appointment.id }, data: { status: "NO_SHOW" } });
    await AuditService.log("consultation.no_show", scope.doctorId, `appointment=${appointment.id}`);
    await this.settle(scope.clinicId, appointment);
    return { patientId: appointment.patientId };
  }

  /** La cita terminó: avanza el plan de sesiones y corren las tareas automáticas. Nada de esto deshace la firma. */
  private static async settle(clinicId: string, appointment: ResolvedAppointment) {
    if (appointment.treatmentPlanId) {
      await AppointmentsService.syncTreatmentPlanStatus(appointment.treatmentPlanId).catch((error) => console.error("[consulta] no se pudo actualizar el plan de sesiones", error));
    }
    await AppointmentAutomationService.onAppointmentChange(clinicId, appointment.id);
    await publish(clinicId, "appointments", appointment.id);
  }

  /** Diagnósticos que este profesional ya usó. Solo los repetidos: un texto único podría hablar de una persona. */
  static async usedDiagnoses(scope: { clinicId: string; doctorId: string }): Promise<Array<{ text: string; code: string; uses: number }>> {
    const codes = [CONSULTATION_SECTIONS.diagnosis.code, CONSULTATION_SECTIONS.diagnosisCode.code];
    const rows = await prisma.observation.findMany({
      where: { clinicId: scope.clinicId, doctorId: scope.doctorId, status: "FINAL", codeSystem: CONSULTATION_SECTION_SYSTEM, code: { in: codes }, valueString: { not: null } },
      orderBy: { effectiveAt: "desc" },
      take: 600,
      select: { code: true, valueString: true, clinicalVisitId: true },
    });
    const visits = new Map<string, { text: string; code: string }>();
    for (const row of rows) {
      if (!row.clinicalVisitId) continue;
      const entry = visits.get(row.clinicalVisitId) ?? { text: "", code: "" };
      entry[row.code === codes[0] ? "text" : "code"] = decryptField(row.valueString).trim();
      visits.set(row.clinicalVisitId, entry);
    }
    const counted = new Map<string, { text: string; code: string; uses: number }>();
    for (const { text, code } of Array.from(visits.values())) {
      if (!text || text.length > 120 || text.includes("\n")) continue;
      const key = text.toLowerCase().replace(/\s+/g, " ");
      const seen = counted.get(key);
      if (seen) {
        seen.uses += 1;
        seen.code ||= code;
      } else counted.set(key, { text, code, uses: 1 });
    }
    return Array.from(counted.values()).filter((d) => d.uses > 1).sort((a, b) => b.uses - a.uses).slice(0, 40);
  }

  /**
   * Firma la consulta: guarda lo escrito, agenda lo acordado y deja una copia del documento, todo junto o nada.
   * Firmar otra vez (doble clic, dos pestañas, señal cortada) devuelve lo que ya quedó, sin repetir nada.
   */
  static async close(scope: SignScope): Promise<ConsultationClosureResult> {
    await ensureClinicalKeyReady();
    const appointment = await this.resolveAppointment(scope);
    const { visitId } = scope.input;
    const already = visitId ? await this.signedResult(scope.clinicId, appointment.id, visitId) : null;
    if (already) return already;

    const visit = await this.findOpenVisit(scope.clinicId, appointment.id, visitId);
    if (!visit) {
      if ((await this.signedVisits(scope.clinicId, appointment.id)).length) throw new VisitClosedError();
      throw new Error("La consulta no está iniciada.");
    }
    try {
      return await this.sign(scope, appointment, visit);
    } catch (error) {
      // Dos firmas a la vez: la segunda la encuentra cerrada, o la hora del control ya tomada por la primera. Recibe lo mismo.
      const stored = await this.signedResult(scope.clinicId, appointment.id, visit.id).catch(() => null);
      if (stored) return stored;
      throw error;
    }
  }

  private static async sign(scope: SignScope, appointment: ResolvedAppointment, visit: OpenVisit): Promise<ConsultationClosureResult> {
    const { clinicId, input } = scope;
    const { patientId } = appointment;
    const type = readSnapshot(visit.attentionSnapshot);
    // Una ausencia no agenda control ni tiene documento.
    const isNoShow = input.outcome === "NO_SHOW";
    if (!isNoShow) assertPossible(input.draft, type);

    // Lo escrito se guarda primero: si algo impide firmar, no se pierde.
    await this.persistDraft({ clinicId, patientId, doctorId: visit.doctorId, visitId: visit.id, draft: input.draft, type, authorId: scope.authorId, baseVersion: scope.baseVersion });

    const followUp = isNoShow ? null : await this.prepareFollowUp(scope, appointment);
    // Firma quien atendió, que en un reemplazo no es el profesional de la cita.
    const doctor = visit.doctorId === appointment.doctorId ? appointment.doctor : await prisma.user.findUniqueOrThrow({ where: { id: visit.doctorId }, select: appointmentInclude.doctor.select });
    const source = isNoShow ? null : await this.documentSource({ clinicId, visitId: visit.id, appointmentId: appointment.id, startAt: appointment.startAt, clinicName: appointment.clinic.name, patient: appointment.patient, doctor, type });
    const closedAt = new Date();
    const appointmentStatus = isNoShow ? ("NO_SHOW" as const) : ("COMPLETED" as const);

    const result = await prisma.$transaction(
      async (tx) => {
        // Solo una firma gana.
        const mine = await tx.clinicalVisit.updateMany({ where: { id: visit.id, closedAt: null }, data: { closedAt, closedById: scope.authorId } });
        if (!mine.count) throw new VisitClosedError();
        // El documento sale de lo guardado, no de la pantalla.
        const saved = await this.readDraft(visit.id, tx);
        if (!isNoShow) assertPossible(saved, type);
        const next = await followUp?.write(tx);
        // Todo lo escrito deja de ser borrador.
        await tx.observation.updateMany({ where: { clinicalVisitId: visit.id, status: "PRELIMINARY" }, data: { status: "FINAL", issuedAt: closedAt } });
        // Marca de cierre: deja constancia de cómo terminó aunque no se haya escrito nada.
        await tx.observation.create({
          data: {
            clinicId,
            patientId,
            doctorId: visit.doctorId,
            clinicalVisitId: visit.id,
            status: "FINAL",
            code: ENCOUNTER_OUTCOME_CODE,
            codeSystem: CONSULTATION_SECTION_SYSTEM,
            codeDisplay: ENCOUNTER_OUTCOME_LABEL,
            categoryCode: "exam",
            categorySystem: OBSERVATION_CATEGORY_SYSTEM,
            categoryDisplay: "Exam",
            valueType: "STRING",
            valueString: appointmentStatus,
            effectiveAt: closedAt,
            issuedAt: closedAt,
          },
        });
        await tx.appointment.update({ where: { id: appointment.id }, data: { status: appointmentStatus } });

        const warnings: string[] = [];
        // Solo medicina (etapas clásicas, o consultas anteriores sin tipo) registra diagnóstico.
        if (!isNoShow && (type ? type.classicStages : true) && !saved.sections.diagnosis?.trim()) warnings.push("La atención quedó cerrada sin diagnóstico registrado.");
        // 1.4: el cobro ya no se escribe en la caja antigua; la cita queda por cobrar en Caja.
        if (!isNoShow && input.charge) warnings.push("El cobro no se guardó aquí: regístralo en Caja, donde la cita aparece por cobrar.");
        const signed: ConsultationClosureResult = {
          patientId,
          appointmentStatus,
          closedAt: closedAt.toISOString(),
          followUpAppointmentId: next?.appointmentId ?? null,
          createdPlanId: next?.planId ?? null,
          chargeRegistered: false,
          warnings,
          document: source ? attentionCopy({ ...source, draft: saved }) : null,
        };
        await tx.clinicalVisit.update({ where: { id: visit.id }, data: { signedCopy: encryptField(JSON.stringify(signed)), closureDraft: null }, select: { id: true } });
        return signed;
      },
      { timeout: 30_000, maxWait: 10_000 },
    );

    await followUp?.after();
    await this.settle(clinicId, appointment);
    await AuditService.log(
      "consultation.close",
      scope.authorId,
      [`appointment=${appointment.id}`, `visit=${visit.id}`, `outcome=${appointmentStatus}`, `followUp=${result.followUpAppointmentId ?? "none"}`, `plan=${result.createdPlanId ?? "none"}`].join("; ")
    );
    return result;
  }

  /** Lo que respondió la firma de esa atención; null si no está firmada o se cerró antes de guardar copias. */
  private static async signedResult(clinicId: string, appointmentId: string, visitId: string): Promise<ConsultationClosureResult | null> {
    const row = await prisma.clinicalVisit.findFirst({ where: { id: visitId, clinicId, appointmentId }, select: { signedCopy: true } });
    return row?.signedCopy ? (JSON.parse(decryptField(row.signedCopy)) as ConsultationClosureResult) : null;
  }

  /** Revisa el control o el plan acordado y devuelve cómo guardarlo junto con la firma. */
  private static async prepareFollowUp(scope: SignScope, appointment: ResolvedAppointment) {
    const request = scope.input.followUp;
    if (!request) return null;
    const startAt = new Date(request.startAt);
    if (Number.isNaN(startAt.valueOf())) throw new Error("La fecha del próximo control no es válida.");
    if (startAt.getTime() <= Date.now()) throw new Error("El próximo control debe quedar en el futuro.");
    const endAt = new Date(startAt.getTime() + Math.max(5, Math.min(480, request.durationMinutes)) * 60000);
    const common = { clinicId: scope.clinicId, patientId: appointment.patientId, doctorId: appointment.doctorId, boxId: request.boxId || appointment.boxId, createdBy: scope.authorId, notes: request.notes ?? null };

    if (request.mode === "single") {
      const { write, after } = await AppointmentsService.prepare({ ...common, startAt, endAt, status: "SCHEDULED", paymentStatus: "PENDING" });
      let item: Awaited<ReturnType<typeof write>> | null = null;
      return {
        write: async (tx: Prisma.TransactionClient) => {
          item = await write(tx);
          return { appointmentId: item.id as string | null, planId: null as string | null };
        },
        after: async () => {
          if (item) await after(item);
        },
      };
    }
    const sessions = request.sessions?.map((session) => ({ startAt: new Date(session.startAt), boxId: session.boxId })).sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
    if (sessions?.some((session) => Number.isNaN(session.startAt.valueOf()) || session.startAt.getTime() <= Date.now())) throw new Error("Las sesiones deben quedar en el futuro.");
    return {
      write: async (tx: Prisma.TransactionClient) => {
        const plan = await TreatmentPlansService.writeContinuous(tx, { ...common, name: request.name, treatmentIds: request.treatmentIds, firstSessionStartAt: startAt, firstSessionEndAt: endAt, totalSessions: request.totalSessions, frequencyDays: request.frequencyDays, sessions, appointmentNotes: request.notes ?? null, allowNoTreatments: true });
        return { appointmentId: plan.firstAppointmentId, planId: plan.id as string | null };
      },
      after: async () => {},
    };
  }

  /** Todo lo que el documento necesita además de lo escrito. */
  private static async documentSource(v: { clinicId: string; visitId: string; appointmentId: string | null; startAt: Date; clinicName: string; patient: ResolvedAppointment["patient"]; doctor: ResolvedAppointment["doctor"]; type: AttentionTypeDef | null }) {
    const reserved = await reservedFor({ clinicId: v.clinicId, userId: v.doctor.id }, v.patient.id);
    const [allergies, prescriptions, previousFields, signature] = await Promise.all([
      patientAllergies(v.clinicId, v.patient.id),
      v.appointmentId ? PrescriptionsService.forAppointment(v.clinicId, v.appointmentId) : [],
      this.previousFieldValues(v.clinicId, v.patient.id, v.visitId, reserved),
      signatureImage(v.doctor.profile?.signatureUrl),
    ]);
    return {
      clinicName: v.clinicName,
      startAt: v.startAt.toISOString(),
      doctor: { name: doctorLabel(v.doctor), specialty: v.doctor.doctorProfile?.specialty ?? v.doctor.doctorProfile?.profession?.name ?? null, rut: v.doctor.doctorProfile?.rut ?? null, signature },
      patient: copyPatient(v.patient, fullName([v.patient.firstName, v.patient.lastName, v.patient.secondLastName]), ageFromBirthDate(v.patient.birthDate)),
      attention: v.type,
      allergies: allergies.status === "unreadable" ? "No se pudieron leer en la ficha" : allergies.text,
      previousFields,
      prescriptions,
    };
  }

  /** Acepta la atención o su cita: el mismo enlace sirve desde la ficha, la agenda y Atenciones. */
  static async signedVisitId(clinicId: string, id: string) {
    const visit = await prisma.clinicalVisit.findFirst({ where: { clinicId, AND: [{ OR: [{ id }, { appointmentId: id }] }, CLOSED_VISIT] }, orderBy: { startedAt: "desc" }, select: { id: true } });
    return visit?.id ?? null;
  }

  /** Una atención firmada, para leerla e imprimirla. Las anteriores a la copia se arman con sus registros, y se avisa. */
  static async signedDocument(scope: { clinicId: string; visitId: string }) {
    const visit = await prisma.clinicalVisit.findFirst({
      where: { id: scope.visitId, clinicId: scope.clinicId, AND: [CLOSED_VISIT] },
      select: {
        id: true,
        patientId: true,
        appointmentId: true,
        startedAt: true,
        closedAt: true,
        signedCopy: true,
        attentionSnapshot: true,
        patient: true,
        doctor: { select: appointmentInclude.doctor.select },
        clinic: { select: { name: true } },
        appointment: { select: { startAt: true } },
        observations: { where: { status: "FINAL" }, orderBy: { effectiveAt: "desc" }, take: 1, select: { effectiveAt: true } },
        _count: { select: { observations: { where: { code: ENCOUNTER_OUTCOME_CODE, valueString: "NO_SHOW" } } } },
      },
    });
    if (!visit) throw new Error("Atención no encontrada.");
    const noShow = visit._count.observations > 0;
    let document = visit.signedCopy ? (JSON.parse(decryptField(visit.signedCopy)) as ConsultationClosureResult).document : null;
    const rebuilt = !document && !noShow;
    if (rebuilt) {
      const draft = await this.readDraft(visit.id, prisma, "FINAL");
      const source = await this.documentSource({ clinicId: scope.clinicId, visitId: visit.id, appointmentId: visit.appointmentId, startAt: visit.appointment?.startAt ?? visit.startedAt, clinicName: visit.clinic.name, patient: visit.patient, doctor: visit.doctor, type: readSnapshot(visit.attentionSnapshot) });
      // Las alergias que se anotaron ese día, no las de hoy.
      document = attentionCopy({ ...source, allergies: draft.sections.allergies ?? "", draft });
    }
    return {
      visitId: visit.id,
      appointmentId: visit.appointmentId,
      patientId: visit.patientId,
      patientName: fullName([visit.patient.firstName, visit.patient.lastName]),
      signed: { at: (visit.closedAt ?? visit.observations[0]?.effectiveAt ?? visit.startedAt).toISOString(), folio: folioOf(visit.appointmentId ?? visit.id) },
      document,
      rebuilt,
      noShow,
    };
  }

  // ----------------------------------------------------------------- helpers

  /** Atenciones ya firmadas sobre esta cita, de la más nueva a la más antigua. Una ausencia no tiene documento. */
  private static async signedVisits(clinicId: string, appointmentId: string) {
    const visits = await prisma.clinicalVisit.findMany({
      where: { clinicId, appointmentId, AND: [CLOSED_VISIT, { NOT: NO_SHOW_VISIT }] },
      orderBy: { startedAt: "desc" },
      select: { id: true, startedAt: true, closedAt: true },
    });
    return visits.map((v) => ({ visitId: v.id, signedAt: (v.closedAt ?? v.startedAt).toISOString() }));
  }

  private static async resolveAppointment(
    scope: ServiceScope & { appointmentId: string }
  ): Promise<ResolvedAppointment> {
    const appointment = await prisma.appointment.findFirst({
      where: {
        id: scope.appointmentId,
        clinicId: scope.clinicId,
        doctorId: scope.replacement ? undefined : scope.doctorId ?? undefined,
      },
      include: appointmentInclude,
    });

    if (!appointment) {
      throw new Error("Cita no encontrada.");
    }

    return appointment;
  }

  /**
   * Atención abierta de una cita. Las firmadas antes de guardar la fecha se reconocen porque ya tienen algo definitivo.
   * `blank`: se registró sin cita y nunca se empezó a escribir.
   */
  private static async findOpenVisit(clinicId: string, appointmentId: string, visitId?: string | null): Promise<OpenVisit | null> {
    const visit = await prisma.clinicalVisit.findFirst({
      where: { clinicId, appointmentId, closedAt: null, ...(visitId ? { id: visitId } : {}), observations: { none: { status: { not: "PRELIMINARY" } } } },
      orderBy: { startedAt: "desc" },
      select: { id: true, doctorId: true, startedAt: true, attentionTypeKey: true, attentionSnapshot: true, closureDraft: true, _count: { select: { observations: true } } },
    });
    return visit && { ...visit, written: visit._count.observations > 0, blank: !visit.attentionTypeKey && !visit._count.observations };
  }

  private static async readDraft(visitId: string, db: Pick<typeof prisma, "observation"> = prisma, status: "PRELIMINARY" | "FINAL" = "PRELIMINARY"): Promise<ConsultationDraft> {
    const rows = await db.observation.findMany({
      where: { clinicalVisitId: visitId, status },
      select: { code: true, codeSystem: true, valueString: true, valueQuantity: true },
    });

    const draft: ConsultationDraft = { sections: {}, vitals: {}, blocks: {} };

    for (const row of rows) {
      if (row.codeSystem === CONSULTATION_SECTION_SYSTEM) {
        const key = sectionKeyFromCode(row.code);
        if (key && row.valueString) draft.sections[key] = decryptField(row.valueString);
        continue;
      }
      if (row.codeSystem === BLOCK_SYSTEM) {
        if (row.valueString) draft.blocks![row.code] = decryptField(row.valueString);
        continue;
      }

      const vitalKey = vitalKeyFromCode(row.code);
      if (vitalKey && row.valueQuantity !== null) {
        draft.vitals[vitalKey] = String(row.valueQuantity).replace(".", ",");
      }
    }

    return draft;
  }

  /**
   * Reemplaza el borrador del encuentro. Solo se tocan las claves enviadas, de
   * modo que guardar una etapa no borra lo escrito en otra.
   */
  private static async persistDraft(params: {
    clinicId: string;
    patientId: string;
    doctorId: string;
    visitId: string;
    draft: ConsultationDraft;
    type?: AttentionTypeDef | null;
    /** Tipo al que pasa la atención: se cambia en la misma operación, con los campos de los dos. */
    moveTo?: AttentionTypeDef;
    /** PA03: quien edita (para la versión) y la versión que tenía su pantalla (para detectar otra edición). */
    authorId?: string;
    baseVersion?: number | null;
  }): Promise<number> {
    // PS09: sin la clave correcta no se guarda nada clínico (ni en claro).
    await ensureClinicalKeyReady();
    const now = new Date();
    const touchedCodes: string[] = [];
    const rows: Prisma.ObservationCreateManyInput[] = [];
    // PA03: valores nuevos en claro por campo (solo en memoria) y el nombre legible de cada código.
    const afterPlain: Record<string, string> = {};
    const labelOf = new Map<string, string>();

    for (const [rawKey, rawValue] of Object.entries(params.draft.sections ?? {})) {
      if (!isConsultationSectionKey(rawKey)) continue;
      const meta = CONSULTATION_SECTIONS[rawKey];
      touchedCodes.push(meta.code);
      labelOf.set(meta.code, meta.label);

      const value = normalizeSectionValue(rawValue ?? "");
      if (!value) continue;
      afterPlain[meta.code] = value;

      rows.push({
        clinicId: params.clinicId,
        patientId: params.patientId,
        doctorId: params.doctorId,
        clinicalVisitId: params.visitId,
        status: "PRELIMINARY",
        code: meta.code,
        codeSystem: CONSULTATION_SECTION_SYSTEM,
        codeDisplay: meta.label,
        categoryCode: "exam",
        categorySystem: OBSERVATION_CATEGORY_SYSTEM,
        categoryDisplay: "Exam",
        valueType: "STRING",
        valueString: encryptField(value),
        effectiveAt: now,
        issuedAt: now,
      });
    }

    // Campos del tipo de atencion: solo se aceptan los ids que trae la estructura con que se abrio.
    const types = [params.type, params.moveTo].flatMap((type) => (type ? [type] : []));
    const allowed = new Set(types.flatMap((type) => Array.from(fieldIdsOf(type))));
    const blockLabels = new Map<string, string>(
      types.flatMap((type) => [...type.blocks.flatMap((b) => b.fields.map((f) => [f.id, f.label] as const)), ...NOTE_FORMATS[type.noteFormat].fields.map((f) => [f.id, f.label] as const)]),
    );
    const touchedBlocks: string[] = [];
    for (const [fieldId, rawValue] of Object.entries(params.draft.blocks ?? {})) {
      if (!allowed.has(fieldId)) continue;
      touchedBlocks.push(fieldId);
      labelOf.set(fieldId, blockLabels.get(fieldId) ?? fieldId);
      const value = normalizeSectionValue(rawValue ?? "");
      if (!value) continue;
      afterPlain[fieldId] = value;
      rows.push({
        clinicId: params.clinicId,
        patientId: params.patientId,
        doctorId: params.doctorId,
        clinicalVisitId: params.visitId,
        status: "PRELIMINARY",
        code: fieldId,
        codeSystem: BLOCK_SYSTEM,
        codeDisplay: fieldId,
        categoryCode: "exam",
        categorySystem: OBSERVATION_CATEGORY_SYSTEM,
        categoryDisplay: "Exam",
        valueType: "STRING",
        valueString: encryptField(value),
        effectiveAt: now,
        issuedAt: now,
      });
    }

    for (const [rawKey, rawValue] of Object.entries(params.draft.vitals ?? {})) {
      if (!isConsultationVitalKey(rawKey)) continue;
      const meta = CONSULTATION_VITALS[rawKey];
      touchedCodes.push(meta.code);
      labelOf.set(meta.code, meta.label);

      const { value } = readVital(rawKey, rawValue);
      if (value === null) continue;
      afterPlain[meta.code] = `${value} ${meta.unit}`.trim();

      rows.push({
        clinicId: params.clinicId,
        patientId: params.patientId,
        doctorId: params.doctorId,
        clinicalVisitId: params.visitId,
        status: "PRELIMINARY",
        code: meta.code,
        codeSystem: LOINC_SYSTEM,
        codeDisplay: meta.label,
        categoryCode: VITAL_SIGNS_CATEGORY,
        categorySystem: OBSERVATION_CATEGORY_SYSTEM,
        categoryDisplay: "Vital Signs",
        valueType: "QUANTITY",
        valueQuantity: value,
        valueUnit: meta.unit,
        effectiveAt: now,
        issuedAt: now,
      });
    }

    if (touchedCodes.length === 0 && touchedBlocks.length === 0 && !params.moveTo) return params.authorId ? currentVersion("consultation", params.visitId) : 0;

    const touchedWhere = {
      clinicalVisitId: params.visitId,
      status: "PRELIMINARY" as const,
      OR: [
        { codeSystem: { not: BLOCK_SYSTEM }, code: { in: touchedCodes } },
        { codeSystem: BLOCK_SYSTEM, code: { in: touchedBlocks } },
      ],
    };
    try {
      return await prisma.$transaction(
        async (tx) => {
          // Firmada, ya no se escribe. Tomar la fila hace esperar a otro guardado de la misma atención.
          const open = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "ClinicalVisit" WHERE "id" = ${params.visitId} AND "closedAt" IS NULL FOR UPDATE`;
          if (!open.length) throw new VisitClosedError();
          // PA03: valores anteriores de los campos tocados, para la versión (se descifran solo en memoria).
          let diff: FieldDiff = {};
          if (params.authorId) {
            await assertNoConflict(tx, { recordType: "consultation", recordId: params.visitId, baseVersion: params.baseVersion, authorId: params.authorId });
            const previous = await tx.observation.findMany({ where: touchedWhere, select: { code: true, valueType: true, valueString: true, valueQuantity: true, valueUnit: true } });
            const beforePlain: Record<string, string> = {};
            for (const o of previous) {
              beforePlain[o.code] = o.valueType === "QUANTITY" ? `${o.valueQuantity ?? ""} ${o.valueUnit ?? ""}`.trim() : decryptField(o.valueString);
            }
            const byCode = diffValues(beforePlain, afterPlain, [...touchedCodes, ...touchedBlocks]);
            diff = Object.fromEntries(Object.entries(byCode).map(([code, d]) => [labelOf.get(code) ?? code, d]));
            if (params.moveTo) diff["Tipo de atención"] = { before: params.type?.name ?? "", after: params.moveTo.name };
          }
          if (params.moveTo) {
            await tx.clinicalVisit.update({
              where: { id: params.visitId },
              data: { attentionTypeKey: params.moveTo.key, attentionSnapshot: params.moveTo as never, noteFormat: params.moveTo.noteFormat },
              select: { id: true },
            });
          }
          await tx.observation.deleteMany({ where: touchedWhere });
          if (rows.length > 0) await tx.observation.createMany({ data: rows });
          if (!params.authorId) return 0;
          return recordVersion(tx, { clinicId: params.clinicId, patientId: params.patientId, recordType: "consultation", recordId: params.visitId, authorId: params.authorId, diff, now });
        },
        { timeout: 20_000, maxWait: 10_000 },
      );
    } catch (error) {
      // Dos personas guardando a la vez la primera versión: la segunda choca con el índice único.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ClinicalConflictError();
      throw error;
    }
  }

  /** Ultimo valor registrado de cada campo en atenciones cerradas anteriores. */
  private static async previousFieldValues(clinicId: string, patientId: string, currentVisitId: string | null, reserved: Reserved) {
    const rows = await prisma.observation.findMany({
      where: {
        clinicId,
        patientId,
        codeSystem: BLOCK_SYSTEM,
        status: "FINAL",
        ...(currentVisitId ? { clinicalVisitId: { not: currentVisitId } } : {}),
      },
      orderBy: { effectiveAt: "desc" },
      take: FIELDS_LOOKBACK_ROWS,
      select: { code: true, valueString: true, effectiveAt: true, clinicalVisit: { select: { doctorId: true, attentionSnapshot: true, doctor: { select: AUTHOR_AREA } } } },
    });
    const out: Record<string, PreviousFieldValue> = {};
    for (const row of rows) {
      if (row.clinicalVisit && reserved(row.clinicalVisit)) continue;
      // La nota de la sesion no se muestra como "antes": cada sesion escribe la suya.
      if (out[row.code] || !row.valueString || row.code.startsWith("note.")) continue;
      out[row.code] = { value: decryptField(row.valueString), at: row.effectiveAt.toISOString() };
    }
    return out;
  }

  /**
   * Resumen clinico del paciente para imprimir: antecedentes, cada atencion cerrada con lo que importa
   * (motivo, diagnostico o analisis, indicaciones, receta, plan y derivacion) y los planes en curso.
   * Sin codigos internos ni montos.
   */
  static async patientSummary(scope: { clinicId: string; patientId: string; viewerId: string }) {
    const patient = await prisma.patient.findFirst({ where: { id: scope.patientId, clinicId: scope.clinicId } });
    if (!patient) throw new Error("Paciente no encontrado.");
    const reserved = await reservedFor({ clinicId: scope.clinicId, userId: scope.viewerId }, patient.id);

    const SUMMARY_SECTIONS: ConsultationSectionKey[] = ["chiefComplaint", "diagnosis", "diagnosisCode", "prescription", "indications", "carePlan", "referral"];
    const codes = SUMMARY_SECTIONS.map((key) => CONSULTATION_SECTIONS[key].code);

    const [backgroundRow, allergies, visits, plans] = await Promise.all([
      prisma.patientBackground.findUnique({ where: { patientId: patient.id } }),
      patientAllergies(scope.clinicId, patient.id),
      prisma.clinicalVisit.findMany({
        where: { clinicId: scope.clinicId, patientId: patient.id, observations: { some: { status: "FINAL" } } },
        orderBy: { startedAt: "desc" },
        take: 60,
        select: {
          id: true,
          appointmentId: true,
          doctorId: true,
          startedAt: true,
          attentionSnapshot: true,
          doctor: { select: { email: true, profile: true, ...AUTHOR_AREA } },
          observations: {
            where: {
              status: "FINAL",
              OR: [
                { codeSystem: CONSULTATION_SECTION_SYSTEM, code: { in: codes } },
                { codeSystem: BLOCK_SYSTEM, code: { startsWith: "note." } },
              ],
            },
            select: { code: true, codeSystem: true, valueString: true },
          },
        },
      }),
      prisma.treatmentPlan.findMany({
        where: { clinicId: scope.clinicId, patientId: patient.id, status: "ACTIVE" },
        select: { name: true, notes: true, appointments: { select: { status: true } } },
      }),
    ]);

    const background = this.readBackground(backgroundRow?.data, backgroundRow?.updatedAt ?? null, {
      carriedAllergies: null,
      carriedMedication: null,
    } as ConsultationHistory);
    background.allergies = allergies.status === "unreadable" ? "No se pudieron leer en la ficha" : allergies.text;

    // Las recetas son de la cita: si hubo más de una atención sobre ella, salen una sola vez.
    const prescriptions = await PrescriptionsService.forAppointments(scope.clinicId, visits.flatMap((v) => v.appointmentId ?? []));
    const printed = new Set<string>();
    const rxOf = (appointmentId: string | null, section: string) => {
      const issued = prescriptions.get(appointmentId ?? "") ?? [];
      const own = appointmentId && !printed.has(appointmentId) ? issued.filter((p) => !p.voided).map((p) => p.text) : [];
      if (appointmentId) printed.add(appointmentId);
      return [...own, handwrittenRx(section, issued.map((p) => p.text))].filter(Boolean).join("\n\n");
    };

    return {
      patient: {
        fullName: fullName([patient.firstName, patient.lastName, patient.secondLastName]),
        run: patient.run,
        age: ageFromBirthDate(patient.birthDate),
        gender: patient.gender,
        phone: patient.phone,
        email: patient.email,
      },
      background,
      visits: visits
        .map((visit) => {
          // Nota de salud mental ajena: se ve que existió, no lo que dice. La receta sí, por seguridad.
          const area = reserved(visit);
          const text = (key: ConsultationSectionKey) => {
            if (area && key !== "prescription") return "";
            const raw = visit.observations.find((o) => o.codeSystem === CONSULTATION_SECTION_SYSTEM && o.code === CONSULTATION_SECTIONS[key].code)?.valueString;
            return raw ? decryptField(raw).trim() : "";
          };
          const snapshot = readSnapshot(visit.attentionSnapshot);
          const note = snapshot && !area ? NOTE_FORMATS[snapshot.noteFormat].fields : [];
          const noteLines = note
            .map((field) => {
              const raw = visit.observations.find((o) => o.codeSystem === BLOCK_SYSTEM && o.code === field.id)?.valueString;
              return raw ? `${field.label}: ${decryptField(raw).trim()}` : "";
            })
            .filter(Boolean);
          return {
            id: visit.id,
            date: visit.startedAt.toISOString(),
            professional: doctorLabel(visit.doctor),
            specialty: visit.doctor.doctorProfile?.specialty ?? null,
            attention: area ? `Atención de ${area}` : snapshot?.name ?? "Consulta",
            reserved: area,
            chiefComplaint: text("chiefComplaint"),
            diagnosis: [text("diagnosis"), text("diagnosisCode") && `CIE-10 ${text("diagnosisCode")}`].filter(Boolean).join(" · "),
            evolution: noteLines.join("\n"),
            prescription: rxOf(visit.appointmentId, text("prescription")),
            indications: text("indications"),
            carePlan: text("carePlan"),
            referral: text("referral"),
          };
        })
        .filter((v) => v.reserved || v.chiefComplaint || v.diagnosis || v.evolution || v.indications || v.prescription),
      plans: plans.map((plan) => ({
        name: plan.name,
        done: plan.appointments.filter((a) => a.status === "COMPLETED").length,
        total: plan.appointments.length,
      })),
    };
  }

  /** Antecedentes guardados; si aun no hay, parte con lo que arrastraban las consultas anteriores. */
  private static readBackground(data: string | undefined, updatedAt: Date | null, history: ConsultationHistory): PatientBackgroundData {
    if (!data) {
      return { ...EMPTY_BACKGROUND, allergies: history.carriedAllergies ?? "", medications: history.carriedMedication ?? "" };
    }
    try {
      const parsed = JSON.parse(decryptField(data)) as Partial<PatientBackgroundData>;
      return {
        allergies: parsed.allergies ?? "",
        diseases: parsed.diseases ?? "",
        medications: parsed.medications ?? "",
        surgeries: parsed.surgeries ?? "",
        contraindications: parsed.contraindications ?? "",
        updatedAt: updatedAt?.toISOString() ?? null,
      };
    } catch {
      return { ...EMPTY_BACKGROUND };
    }
  }

  private static serializeAppointment(appointment: ResolvedAppointment) {
    const payment = appointment.paymentHistory;

    return {
      id: appointment.id,
      startAt: appointment.startAt.toISOString(),
      endAt: appointment.endAt.toISOString(),
      status: appointment.status,
      paymentStatus: appointment.paymentStatus,
      notes: appointment.notes,
      arrivedAt: appointment.arrivedAt?.toISOString() ?? null,
      delayMinutes: appointment.delayMinutes,
      doctorId: appointment.doctorId,
      doctorName: doctorLabel(appointment.doctor),
      doctorRut: appointment.doctor.doctorProfile?.rut ?? null,
      doctorSpecialty:
        appointment.doctor.doctorProfile?.specialty ?? appointment.doctor.doctorProfile?.profession?.name ?? null,
      doctorSignatureUrl: appointment.doctor.profile?.signatureUrl ?? null,
      clinicName: appointment.clinic.name,
      boxId: appointment.boxId,
      boxName: appointment.box.name,
      videoLink: appointment.videoLink,
      service: appointment.treatment?.name ?? null,
      treatmentPlan: appointment.treatmentPlan
        ? {
            id: appointment.treatmentPlan.id,
            name: appointment.treatmentPlan.name,
            sessionIndex: appointment.planSessionIndex,
            totalSessions: appointment.treatmentPlan._count.appointments,
          }
        : null,
      paymentEntry: payment
        ? {
            id: payment.id,
            status: payment.status,
            amount: toNumber(payment.amount),
            notes: payment.notes,
            treatment: {
              id: payment.patientTreatment.treatment.id,
              name: payment.patientTreatment.treatment.name,
              price: toNumber(payment.patientTreatment.treatment.price),
            },
          }
        : null,
    };
  }

  private static async buildHistory(params: {
    clinicId: string;
    patientId: string;
    appointmentId: string;
    currentVisitId: string | null;
    reserved: Reserved;
  }): Promise<ConsultationHistory> {
    const { clinicId, patientId, currentVisitId } = params;
    const sectionCodes = [
      CONSULTATION_SECTIONS.chiefComplaint.code,
      CONSULTATION_SECTIONS.diagnosis.code,
      CONSULTATION_SECTIONS.indications.code,
    ];

    const [
      previousVisits,
      vitalRows,
      carriedRows,
      plans,
      patientTreatments,
      records,
      totalVisits,
      upcoming,
    ] = await Promise.all([
      prisma.clinicalVisit.findMany({
        where: {
          clinicId,
          patientId,
          ...(currentVisitId ? { id: { not: currentVisitId } } : {}),
          AND: [{ NOT: BLANK_VISIT }, { NOT: NO_SHOW_VISIT }],
        },
        orderBy: { startedAt: "desc" },
        take: TIMELINE_SIZE,
        select: {
          id: true,
          startedAt: true,
          appointmentId: true,
          doctorId: true,
          attentionTypeKey: true,
          attentionSnapshot: true,
          closedAt: true,
          _count: { select: { observations: { where: { status: "FINAL" } } } },
          doctor: { select: { email: true, profile: true, ...AUTHOR_AREA } },
          observations: {
            where: {
              OR: [
                { codeSystem: CONSULTATION_SECTION_SYSTEM, code: { in: sectionCodes } },
                // Las especialidades sin diagnostico dejan su lectura y su plan en la nota (A y P).
                { codeSystem: BLOCK_SYSTEM, code: { in: ["note.a", "note.p"] } },
              ],
            },
            select: { code: true, valueString: true },
          },
        },
      }),
      prisma.observation.findMany({
        where: {
          clinicId,
          patientId,
          codeSystem: LOINC_SYSTEM,
          status: "FINAL",
          ...(currentVisitId ? { clinicalVisitId: { not: currentVisitId } } : {}),
        },
        orderBy: { effectiveAt: "desc" },
        take: VITALS_LOOKBACK_ROWS,
        select: { code: true, valueQuantity: true, valueUnit: true, effectiveAt: true },
      }),
      prisma.observation.findMany({
        where: {
          clinicId,
          patientId,
          codeSystem: CONSULTATION_SECTION_SYSTEM,
          status: "FINAL",
          code: {
            in: [
              CONSULTATION_SECTIONS.allergies.code,
              CONSULTATION_SECTIONS.currentMedication.code,
            ],
          },
        },
        orderBy: { effectiveAt: "desc" },
        take: 20,
        select: { code: true, valueString: true },
      }),
      prisma.treatmentPlan.findMany({
        where: { clinicId, patientId },
        orderBy: { startsAt: "desc" },
        take: 5,
        select: {
          id: true,
          name: true,
          status: true,
          appointments: { select: { status: true, startAt: true } },
        },
      }),
      prisma.patientTreatment.findMany({
        where: { patientId, patient: { clinicId } },
        orderBy: { performedAt: "desc" },
        take: 8,
        select: {
          id: true,
          performedAt: true,
          treatment: { select: { name: true } },
          payments: {
            orderBy: { recordedAt: "desc" },
            take: 1,
            select: { amount: true, status: true },
          },
        },
      }),
      prisma.clinicalRecord.findMany({
        where: { clinicId, patientId },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          createdAt: true,
          appointmentId: true,
          doctorId: true,
          template: { select: { name: true } },
          doctor: { select: { email: true, profile: true, ...AUTHOR_AREA } },
        },
      }),
      prisma.clinicalVisit.count({ where: { clinicId, patientId, AND: [{ NOT: BLANK_VISIT }, { NOT: NO_SHOW_VISIT }] } }),
      prisma.appointment.findMany({
        where: {
          clinicId,
          patientId,
          id: { not: params.appointmentId },
          startAt: { gt: new Date() },
          status: { in: ["SCHEDULED", "CONFIRMED"] },
        },
        orderBy: { startAt: "asc" },
        take: 5,
        select: {
          id: true,
          startAt: true,
          doctor: { select: { email: true, profile: true } },
          box: { select: { name: true } },
        },
      }),
    ]);

    const lastVitals: Partial<Record<ConsultationVitalKey, ConsultationVitalReading>> = {};
    for (const row of vitalRows) {
      const key = vitalKeyFromCode(row.code);
      if (!key || lastVitals[key] || row.valueQuantity === null) continue;
      lastVitals[key] = {
        value: row.valueQuantity,
        unit: row.valueUnit,
        effectiveAt: row.effectiveAt.toISOString(),
      };
    }

    const carried: Partial<Record<ConsultationSectionKey, string>> = {};
    for (const row of carriedRows) {
      const key = sectionKeyFromCode(row.code);
      if (!key || carried[key] || !row.valueString) continue;
      carried[key] = decryptField(row.valueString);
    }

    const sectionOf = (
      observations: Array<{ code: string; valueString: string | null }>,
      key: ConsultationSectionKey
    ) => {
      const raw = observations.find((item) => item.code === CONSULTATION_SECTIONS[key].code)?.valueString;
      return raw ? decryptField(raw) : null;
    };

    const blockOf = (observations: Array<{ code: string; valueString: string | null }>, code: string) => {
      const raw = observations.find((item) => item.code === code)?.valueString;
      return raw ? decryptField(raw) : null;
    };

    return {
      timeline: previousVisits.map((visit) => {
        const area = params.reserved(visit);
        return {
        id: visit.id,
        startedAt: visit.startedAt.toISOString(),
        appointmentId: visit.appointmentId,
        doctorId: visit.doctorId,
        doctorName: doctorLabel(visit.doctor),
        attentionTypeKey: visit.attentionTypeKey ?? null,
        attentionName: area ? null : readSnapshot(visit.attentionSnapshot)?.name ?? null,
        signed: Boolean(visit.closedAt) || visit._count.observations > 0,
        reserved: area,
        chiefComplaint: area ? null : sectionOf(visit.observations, "chiefComplaint"),
        diagnosis: area ? null : sectionOf(visit.observations, "diagnosis") ?? blockOf(visit.observations, "note.a"),
        indications: area ? null : sectionOf(visit.observations, "indications") ?? blockOf(visit.observations, "note.p"),
        };
      }),
      lastVitals,
      carriedAllergies: carried.allergies ?? null,
      carriedMedication: carried.currentMedication ?? null,
      plans: plans.map((plan) => {
        const upcomingSessions = plan.appointments
          .filter((item) => item.status === "SCHEDULED" || item.status === "CONFIRMED")
          .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());

        return {
          id: plan.id,
          name: plan.name,
          status: plan.status,
          totalSessions: plan.appointments.length,
          completedSessions: plan.appointments.filter((item) => item.status === "COMPLETED").length,
          nextSessionAt: upcomingSessions[0]?.startAt.toISOString() ?? null,
        };
      }),
      treatments: patientTreatments.map((item) => ({
        id: item.id,
        name: item.treatment.name,
        performedAt: item.performedAt.toISOString(),
        amount: item.payments[0] ? toNumber(item.payments[0].amount) : null,
        paymentStatus: item.payments[0]?.status ?? null,
      })),
      records: records.map((record) => ({
        id: record.id,
        templateName: params.reserved(record) ? "Ficha reservada" : record.template.name,
        createdAt: record.createdAt.toISOString(),
        doctorName: doctorLabel(record.doctor),
        belongsToThisAppointment: record.appointmentId === params.appointmentId,
      })),
      totalVisits,
      lastVisitAt: previousVisits[0]?.startedAt.toISOString() ?? null,
      upcomingAppointments: upcoming.map((item) => ({
        id: item.id,
        startAt: item.startAt.toISOString(),
        doctorName: doctorLabel(item.doctor),
        boxName: item.box.name,
      })),
    };
  }
}
