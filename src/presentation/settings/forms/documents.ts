import { BadgeCheck, Calculator, ClipboardList, FileSignature, FileText, FlaskConical, Pill, type LucideIcon } from "lucide-react";
import type { FieldType } from "@/domain/form-templates/entities/FormTemplate";
import { DOCUMENT_VARIABLES, TEXT_DOCUMENT_TYPES, type DocumentTemplateType } from "@/lib/documents/documentTemplate";

export type ServerField = { label: string; fieldType: FieldType; position: number; isRequired: boolean; options: string | null; defaultValue: string | null };
export type Doc = {
  id: string;
  name: string;
  templateType: DocumentTemplateType;
  version: number;
  includeLogo: boolean;
  body: string | null;
  ownerDoctorId: string | null;
  owner?: string | null;
  fields: ServerField[];
  _count: { clinicalRecords: number };
};

type Def = { name: string; hint: string; icon: LucideIcon; /** «Nueva receta», «Nuevo informe». */ fresh: string; placeholder: string; where: string; /** Datos que más se usan en este documento. */ common: string[] };

const PATIENT = ["paciente.nombre", "paciente.rut", "paciente.edad"];

/** Cada documento con su nombre de todos los días y dónde aparece después. */
export const DOCS: Record<DocumentTemplateType, Def> = {
  PRESCRIPTION: { name: "Receta", hint: "Medicamentos e indicaciones para la casa.", icon: Pill, fresh: "Nueva receta", placeholder: "Receta médica", where: "Se usa al recetar en la atención.", common: [...PATIENT, "consulta.diagnostico", "consulta.receta", "consulta.indicaciones", "fecha"] },
  ORDER: { name: "Orden de examen", hint: "Los exámenes que pide el profesional.", icon: FlaskConical, fresh: "Nueva orden de examen", placeholder: "Orden de exámenes de sangre", where: "Se usa al pedir exámenes.", common: [...PATIENT, "consulta.diagnostico", "profesional.nombre", "fecha"] },
  CONSENT: { name: "Consentimiento", hint: "Lo que el paciente firma antes de un procedimiento.", icon: FileSignature, fresh: "Nuevo consentimiento", placeholder: "Consentimiento de infiltración", where: "El paciente lo firma desde su celular o en la clínica.", common: ["paciente.nombre", "paciente.rut", "profesional.nombre", "sede.nombre", "fecha"] },
  BUDGET: { name: "Presupuesto", hint: "Precio y condiciones de un tratamiento.", icon: Calculator, fresh: "Nuevo presupuesto", placeholder: "Presupuesto dental", where: "Se usa al enviar un presupuesto.", common: ["paciente.nombre", "paciente.rut", "tratamiento.nombre", "tratamiento.detalle", "presupuesto.total", "presupuesto.vigencia", "presupuesto.condiciones"] },
  REPORT: { name: "Informe", hint: "Preguntas que responde el profesional, listas para imprimir.", icon: ClipboardList, fresh: "Nuevo informe", placeholder: "Informe kinésico", where: "Aparece en la atención, en Agregar ficha.", common: [] },
  ATTENDANCE_CERTIFICATE: { name: "Certificado de asistencia", hint: "Para el trabajo o el colegio.", icon: BadgeCheck, fresh: "Nuevo certificado de asistencia", placeholder: "Certificado de asistencia", where: "Aparece en la atención, en Agregar ficha.", common: [] },
  GENERIC: { name: "Otro documento", hint: "Una carta, instrucciones o lo que necesites.", icon: FileText, fresh: "Nuevo documento", placeholder: "Indicaciones después del procedimiento", where: "Se entrega desde la ficha del paciente, en Documentos.", common: ["paciente.nombre", "paciente.rut", "profesional.nombre", "sede.nombre", "fecha"] },
};

export const ADMIN_DOCS: DocumentTemplateType[] = ["PRESCRIPTION", "ORDER", "CONSENT", "BUDGET", "REPORT", "ATTENDANCE_CERTIFICATE", "GENERIC"];
export const DOCTOR_DOCS: DocumentTemplateType[] = ["PRESCRIPTION", "ORDER", "REPORT"];

/** Los documentos con texto se escriben; los otros son una lista de preguntas. */
export const isText = (type: DocumentTemplateType, body: string | null | undefined) => TEXT_DOCUMENT_TYPES.includes(type) || (type === "CONSENT" && body !== null);

/** Datos que ese documento sí puede completar: un consentimiento no tiene total del presupuesto. */
export function dataFor(type: DocumentTemplateType) {
  return DOCUMENT_VARIABLES.filter((v) => {
    if (v.key.startsWith("presupuesto.")) return type === "BUDGET";
    if (v.key === "consulta.diagnostico") return type === "PRESCRIPTION" || type === "ORDER";
    if (v.key.startsWith("consulta.")) return type === "PRESCRIPTION";
    return true;
  });
}

const PERSON = "<p>Paciente: {{paciente.nombre}} · RUT {{paciente.rut}} · {{paciente.edad}}</p>";
/** Con qué parte cada documento, para no empezar en blanco. */
export const STARTERS: Partial<Record<DocumentTemplateType, string>> = {
  ORDER: `${PERSON}<p>Solicito los siguientes exámenes:</p><p></p><p>Diagnóstico o motivo:</p><p></p>`,
  PRESCRIPTION: `${PERSON}<p>Diagnóstico: {{consulta.diagnostico}}</p><h3>Medicamentos</h3><p>{{consulta.receta}}</p><h3>Indicaciones</h3><p>{{consulta.indicaciones}}</p>`,
  BUDGET:
    "<p>Paciente: {{paciente.nombre}} · RUT {{paciente.rut}}</p><p>Tratamiento: <strong>{{tratamiento.nombre}}</strong></p><p>{{tratamiento.detalle}}</p><p><strong>Total: {{tratamiento.total}}</strong></p><p>Este presupuesto es válido por 30 días desde el {{fecha}}.</p>",
  GENERIC: "<p>En {{sede.nombre}}, a {{fecha}}.</p><p></p>",
  CONSENT:
    "<p>Yo, {{paciente.nombre}}, RUT {{paciente.rut}}, declaro que el equipo de {{sede.nombre}} me explicó el procedimiento, sus objetivos, beneficios, riesgos y alternativas, y que pude hacer preguntas.</p><h3>Procedimiento</h3><p></p><h3>Riesgos y cuidados</h3><p></p><p>Entiendo que puedo revocar este consentimiento cuando quiera, antes del procedimiento.</p>",
};

const field = (label: string, fieldType: FieldType, options: string | null = null, isRequired = false): Omit<ServerField, "position"> => ({ label, fieldType, options, isRequired, defaultValue: null });
export const STARTER_QUESTIONS: Partial<Record<DocumentTemplateType, Array<Omit<ServerField, "position">>>> = {
  REPORT: [field("Paciente", "VARIABLE", "patient_full_name"), field("Motivo", "TEXT", null, true), field("Evaluación", "TEXTAREA"), field("Indicaciones", "TEXTAREA"), field("Firma del profesional", "SIGNATURE", "doctor")],
  ATTENDANCE_CERTIFICATE: [field("Paciente", "VARIABLE", "patient_full_name"), field("RUT", "VARIABLE", "patient_rut"), field("Fecha de la atención", "VARIABLE", "appointment_date"), field("Hora", "VARIABLE", "appointment_time"), field("Para presentar en", "TEXT"), field("Firma del profesional", "SIGNATURE", "doctor")],
};
