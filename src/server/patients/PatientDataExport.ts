import { strToU8, zipSync } from "fflate";
import { prisma } from "@/lib/prisma";
import { decryptField } from "@/server/security/fieldCrypto";
import { exportFileName, readmeText, sanitizeForExport, type ExportSection } from "@/server/patients/patientExportFormat";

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

type Delegate = { findMany(args: unknown): Promise<unknown[]> };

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

/** Arma el ZIP con todos los datos del paciente de la sede. No registra nada: lo hace la ruta. */
export async function buildPatientExport(input: { clinicId: string; patientId: string; exportedBy: string; now?: Date }) {
  const now = input.now ?? new Date();
  const patient = await prisma.patient.findFirst({ where: { id: input.patientId, clinicId: input.clinicId } });
  if (!patient) throw new PatientNotFoundError();
  const clinic = await prisma.clinic.findUnique({ where: { id: input.clinicId }, select: { name: true } });

  const sections: ExportSection[] = [];
  for (const s of EXPORT_SECTIONS) {
    const rows = await delegateOf(s.model).findMany({ where: { patientId: patient.id }, take: MAX_ROWS + 1 });
    const truncated = rows.length > MAX_ROWS;
    sections.push({ file: s.file, label: s.label, rows: (truncated ? rows.slice(0, MAX_ROWS) : rows).map((r) => sanitizeForExport(r, decryptField)), truncated });
  }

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
  };
}
