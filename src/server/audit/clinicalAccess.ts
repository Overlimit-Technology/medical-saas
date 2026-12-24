import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";

const RESOURCE_LABEL: Record<string, string> = {
  fichas: "las fichas",
  ficha: "una ficha",
  atenciones: "las atenciones",
  atencion: "una atención",
  historial_cambios: "el historial de cambios",
  imagenologia: "las imágenes",
  imagenologia_archivo: "una imagen",
};

/** Nombre del paciente para el historial (solo el nombre: nunca contenido clínico). */
async function patientName(clinicId: string, refs: Record<string, string | null | undefined>) {
  try {
    if (refs.patient) {
      const p = await prisma.patient.findFirst({ where: { id: refs.patient, clinicId }, select: { firstName: true, lastName: true } });
      return p ? `${p.firstName} ${p.lastName}`.trim() : null;
    }
    if (refs.appointment) {
      const a = await prisma.appointment.findFirst({ where: { id: refs.appointment, clinicId }, select: { patient: { select: { firstName: true, lastName: true } } } });
      return a ? `${a.patient.firstName} ${a.patient.lastName}`.trim() : null;
    }
  } catch {
    // El nombre es solo para leer mejor el historial.
  }
  return null;
}

/**
 * Registro de cada lectura de datos clínicos (Ley 20.584 y 21.719: todo acceso clínico queda en AuditLog).
 * Solo guarda ids y el nombre del paciente, nunca el contenido clínico. Si el registro falla, no se corta la lectura.
 */
export async function logClinicalAccess(
  session: { userId: string; clinicId: string },
  resource: string,
  refs: Record<string, string | null | undefined> = {},
) {
  const detail = [
    `clinic=${session.clinicId}`,
    `recurso=${resource}`,
    ...Object.entries(refs)
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => `${k}=${v}`),
  ].join(" ");
  const name = await patientName(session.clinicId, refs);
  await AuditService.record({
    clinicId: session.clinicId,
    actorId: session.userId,
    module: "ficha",
    action: "record_viewed",
    security: true,
    entityType: refs.patient ? "patient" : refs.appointment ? "appointment" : "clinical_record",
    entityId: refs.patient ?? refs.appointment ?? refs.record ?? null,
    summary: `Abrió ${RESOURCE_LABEL[resource] ?? resource}${name ? ` de ${name}` : ""}`,
    detail,
  });
}
