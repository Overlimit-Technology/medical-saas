import { strToU8, zipSync } from "fflate";
import { reservedText } from "@/lib/clinical/careReasons";
import { prisma } from "@/lib/prisma";
import { AUTHOR_AREA, reservedFor, type Viewer } from "@/server/clinical/CareAccess";
import { decryptField } from "@/server/security/fieldCrypto";
import { exportFileName, readmeText, sanitizeForExport, type ExportSection, type ReservedNotes } from "@/server/patients/patientExportFormat";

/** Tope por sección: una ficha normal está muy por debajo; evita que una exportación se coma la función. */
export const MAX_ROWS = 5000;

/**
 * Tablas con `patientId`. Lista fija (no viene de afuera). Al agregar un modelo con `patientId`,
 * `tests/patientExport.test.ts` avisa si falta aquí.
 */
export const EXPORT_SECTIONS = [
  { model: "Appointment", file: "citas.json", label: "Citas" },
  { model: "ClinicalVisit", file: "atenciones.json", label: "Atenciones" },
  { model: "ClinicalRecord", file: "fichas.json", label: "Fichas clínicas" },
  { model: "ClinicalRecordVersion", file: "fichas_versiones.json", label: "Versiones de fichas" },
  { model: "ClinicalAddendum", file: "anexos.json", label: "Anexos de atenciones" },
  { model: "ClinicalAttachment", file: "adjuntos.json", label: "Adjuntos de atenciones" },
  { model: "Observation", file: "observaciones.json", label: "Observaciones y signos" },
  { model: "PatientBackground", file: "antecedentes.json", label: "Antecedentes" },
  { model: "PatientTreatment", file: "tratamientos.json", label: "Tratamientos" },
  { model: "TreatmentPlan", file: "planes.json", label: "Planes de tratamiento" },
  { model: "ExamOrder", file: "examenes_ordenes.json", label: "Órdenes de examen" },
  { model: "ExamResult", file: "examenes_resultados.json", label: "Resultados de exámenes" },
  { model: "Prescription", file: "recetas.json", label: "Recetas" },
  { model: "PatientImaging", file: "imagenes.json", label: "Imágenes" },
  { model: "ImagingStudy", file: "estudios_dicom.json", label: "Estudios DICOM" },
  { model: "PatientDocument", file: "documentos.json", label: "Documentos emitidos" },
  { model: "PatientConsent", file: "consentimientos.json", label: "Consentimientos" },
  { model: "ConsentRequest", file: "solicitudes_consentimiento.json", label: "Solicitudes de consentimiento" },
  { model: "ConsentAcceptance", file: "consentimientos_aceptados.json", label: "Consentimientos aceptados (versión, fecha, origen y canales)" },
  { model: "Budget", file: "presupuestos.json", label: "Presupuestos" },
  { model: "Sale", file: "ventas.json", label: "Ventas y cobros" },
  { model: "Payment", file: "pagos_en_linea.json", label: "Pagos en línea (abonos y cuentas)" },
  { model: "PatientAgreement", file: "convenios.json", label: "Convenios" },
  { model: "AgreementReceivable", file: "convenios_cobros.json", label: "Cobros a convenios" },
  { model: "SatisfactionSurvey", file: "encuestas.json", label: "Encuestas" },
  { model: "AdverseEvent", file: "eventos_adversos.json", label: "Incidentes" },
  { model: "ClinicEventRegistration", file: "eventos.json", label: "Inscripciones a eventos" },
  { model: "MassSendRecipient", file: "envios_masivos.json", label: "Envíos masivos" },
  { model: "OutboundMessage", file: "mensajes_enviados.json", label: "Mensajes enviados" },
  { model: "WaitlistEntry", file: "lista_espera.json", label: "Lista de espera" },
  { model: "Task", file: "tareas.json", label: "Tareas" },
  { model: "TaskItem", file: "tareas_items.json", label: "Ítems de tareas" },
  { model: "PatientPortalAccess", file: "portal_accesos.json", label: "Accesos al portal" },
  { model: "PatientAccount", file: "portal_cuenta.json", label: "Cuenta del portal" },
  { model: "StoredFile", file: "archivos.json", label: "Archivos guardados" },
  { model: "ClinicalAccessLog", file: "registro_accesos.json", label: "Quién abrió su ficha" },
  { model: "SalaReplacement", file: "reemplazos.json", label: "Reemplazos de profesional en la sala" },
  { model: "InventoryMovement", file: "insumos.json", label: "Insumos y lotes usados en sus atenciones" },
] as const;

type Row = Record<string, unknown> & { id: string };
type Delegate = { findMany(args: unknown): Promise<Row[]> };

/** Las respuestas de una ficha y los exámenes de una orden viven en otra tabla: sin esto la sección saldría sin contenido. */
const CONTENT: Partial<Record<(typeof EXPORT_SECTIONS)[number]["model"], object>> = {
  ClinicalRecord: { template: { select: { name: true } }, values: { select: { value: true, field: { select: { label: true } } } } },
  ExamOrder: { items: true },
  PatientImaging: { readings: { orderBy: { createdAt: "asc" }, select: { text: true, authorName: true, createdAt: true } } },
};
/** Lo que no aporta a la persona y pesa: la miniatura es la misma imagen, más chica. */
const WITHOUT: Partial<Record<(typeof EXPORT_SECTIONS)[number]["model"], object>> = { PatientImaging: { thumbnail: true } };
/** Lo que se quitó de la ficha no es de esta persona (o estaba repetido): no sale en sus datos. */
const ONLY: Partial<Record<(typeof EXPORT_SECTIONS)[number]["model"], object>> = { PatientImaging: { removedAt: null } };

/** De qué nota es cada fila, para saber si es reservada. */
const NOTE_OF: Partial<Record<(typeof EXPORT_SECTIONS)[number]["model"], (row: Row) => unknown>> = {
  ClinicalVisit: (r) => r.id,
  ClinicalRecord: (r) => r.id,
  PatientDocument: (r) => r.id,
  ClinicalRecordVersion: (r) => r.recordId,
  ClinicalAddendum: (r) => r.visitId,
  ClinicalAttachment: (r) => r.visitId,
  Observation: (r) => r.clinicalVisitId ?? r.id,
};

function delegateOf(model: string): Delegate {
  const key = model.charAt(0).toLowerCase() + model.slice(1);
  const delegate = (prisma as unknown as Record<string, Delegate | undefined>)[key];
  if (!delegate?.findMany) throw new Error(`Modelo sin acceso: ${model}`);
  return delegate;
}

export class PatientNotFoundError extends Error {
  status = 404;
  constructor() {
    super("Paciente no encontrado.");
  }
}

/**
 * Las notas de salud mental que quien exporta no puede leer (D-271): siguen reservadas aquí. Van con su fecha y a quién
 * pedírselas, porque la persona sí tiene derecho a ellas.
 */
async function reservedNotes(viewer: Viewer, patientId: string) {
  const reserved = await reservedFor(viewer, patientId);
  const where = { clinicId: viewer.clinicId, patientId };
  const [visits, records, documents, loose] = await Promise.all([
    prisma.clinicalVisit.findMany({ where, select: { id: true, doctorId: true, attentionSnapshot: true } }),
    prisma.clinicalRecord.findMany({ where, select: { id: true, doctorId: true } }),
    prisma.patientDocument.findMany({ where: { ...where, clinical: true, templateType: "REPORT" }, select: { id: true, createdById: true } }),
    prisma.observation.findMany({ where: { ...where, clinicalVisitId: null }, select: { id: true, doctorId: true } }),
  ]);
  const notes: Array<{ id: string; doctorId: string; attentionSnapshot?: unknown }> = [...visits, ...records, ...documents.map((d) => ({ id: d.id, doctorId: d.createdById })), ...loose];
  const authors = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: Array.from(new Set(notes.map((n) => n.doctorId))) } },
        select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } }, ...AUTHOR_AREA },
      })
    ).map((u) => [u.id, u]),
  );
  const found = new Map<string, { area: string; authorId: string; author: string }>();
  for (const note of notes) {
    const doctor = authors.get(note.doctorId) ?? null;
    const area = reserved({ ...note, doctor });
    if (area) found.set(note.id, { area, authorId: note.doctorId, author: `${doctor?.profile?.firstName ?? ""} ${doctor?.profile?.lastName ?? ""}`.trim() || doctor?.email || "quien la escribió" });
  }
  return found;
}

/** Arma el ZIP con todos los datos del paciente de la sede. No registra nada: lo hace la ruta. */
export async function buildPatientExport(input: { clinicId: string; patientId: string; userId: string; exportedBy: string; now?: Date }) {
  const now = input.now ?? new Date();
  const patient = await prisma.patient.findFirst({ where: { id: input.patientId, clinicId: input.clinicId } });
  if (!patient) throw new PatientNotFoundError();
  const clinic = await prisma.clinic.findUnique({ where: { id: input.clinicId }, select: { name: true } });

  const reserved = await reservedNotes(input, patient.id);
  const sections: ExportSection[] = [];
  for (const s of EXPORT_SECTIONS) {
    const include = CONTENT[s.model];
    const omit = WITHOUT[s.model];
    const rows = await delegateOf(s.model).findMany({ where: { patientId: patient.id, ...ONLY[s.model] }, take: MAX_ROWS + 1, ...(include ? { include } : {}), ...(omit ? { omit } : {}) });
    const truncated = rows.length > MAX_ROWS;
    const open = (row: Row) => {
      const note = reserved.get(String(NOTE_OF[s.model]?.(row)));
      if (!note) return sanitizeForExport(row, decryptField);
      return sanitizeForExport({ id: row.id, fecha: row.startedAt ?? row.effectiveAt ?? row.issuedAt ?? row.createdAt, reservada: reservedText(note.area), pedirla_a: note.author }, decryptField);
    };
    sections.push({ file: s.file, label: s.label, rows: (truncated ? rows.slice(0, MAX_ROWS) : rows).map(open), truncated });
  }
  const byAuthor = new Map<string, ReservedNotes>();
  for (const { area, author, authorId } of Array.from(reserved.values())) {
    const seen = byAuthor.get(authorId) ?? { area, author, authorId, notes: 0 };
    byAuthor.set(authorId, { ...seen, notes: seen.notes + 1 });
  }
  const reservedBy = Array.from(byAuthor.values());

  const json = (value: unknown) => strToU8(JSON.stringify(value, null, 2));
  const files: Record<string, Uint8Array> = {
    "LEEME.txt": strToU8(
      readmeText({
        clinicName: clinic?.name ?? "",
        patientName: `${patient.firstName} ${patient.lastName}${patient.secondLastName ? ` ${patient.secondLastName}` : ""}`,
        exportedBy: input.exportedBy,
        now,
        sections,
        maxRows: MAX_ROWS,
        reserved: reservedBy,
      }),
    ),
    "paciente.json": json(sanitizeForExport(patient, decryptField)),
  };
  for (const s of sections) files[s.file] = json(s.rows);

  const zip = zipSync(files, { level: 6, mtime: now });
  return {
    zip,
    fileName: exportFileName(patient, now),
    patientName: `${patient.firstName} ${patient.lastName}`.trim(),
    counts: Object.fromEntries(sections.map((s) => [s.file, s.rows.length])),
    /** Quiénes escribieron las notas que no van: a esas personas hay que avisarles. */
    reserved: reservedBy,
  };
}
