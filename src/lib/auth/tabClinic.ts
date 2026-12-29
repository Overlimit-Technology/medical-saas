/**
 * La sede activa vive en una cookie que comparten todas las pestañas. Si en otra se cambia de sede, esta sigue mostrando
 * la anterior: cada guardado dice de qué sede es la pantalla, y el servidor no lo acepta si ya no es la activa.
 */
export const TAB_CLINIC_HEADER = "x-zs-clinic";
export const CLINIC_CHANGED = "CLINIC_CHANGED";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);
/** Estas no guardan nada en una sede, o son justo las que la cambian. */
const FREE = ["/api/auth/", "/api/clinics/select", "/api/clinics/clear", "/api/avisos/", "/api/monitoring/", "/api/public/"];

export function saysClinic(method: string, path: string) {
  return !READS.has(method.toUpperCase()) && path.startsWith("/api/") && !FREE.some((p) => path.startsWith(p));
}

export function clinicMismatch(tabClinicId: string | null | undefined, activeClinicId: string) {
  return Boolean(tabClinicId) && tabClinicId !== activeClinicId;
}
