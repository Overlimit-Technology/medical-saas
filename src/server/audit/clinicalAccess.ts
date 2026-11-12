import { AuditService } from "@/server/audit/AuditService";

/**
 * Registro de cada lectura de datos clínicos (Ley 20.584 y 21.719: todo acceso clínico queda en AuditLog).
 * Solo guarda ids, nunca el contenido clínico. Si el registro falla, no se corta la lectura,
 * pero queda en el log del servidor.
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
  try {
    await AuditService.log("clinical.read", session.userId, detail);
  } catch (error) {
    console.error("[audit] no se pudo registrar el acceso clínico", detail, error);
  }
}
