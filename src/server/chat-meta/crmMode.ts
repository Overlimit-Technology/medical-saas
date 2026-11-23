// Modo prototipo del CRM de mensajeria (docs/CRM-MENSAJERIA.md).
//
// CRM_DEMO_MODE=1 hace que la bandeja, los canales, las plantillas y la IA usen un almacen
// separado con datos de ejemplo y un Meta simulado. Nunca lee ni escribe la bandeja real:
// los datos falsos y los reales viven en almacenes distintos (ver chatStore.ts).
// Por defecto esta apagado; se puede encender en cualquier entorno (incluido Vercel) solo por variable.

function flag(name: string) {
  const value = process.env[name]?.trim().toLowerCase();
  return value === "1" || value === "true" || value === "si" || value === "yes";
}

export function isCrmDemoMode() {
  return flag("CRM_DEMO_MODE");
}

// Donde viven los datos de ejemplo: "memory" (por defecto, se pierden al reiniciar el servidor)
// o "mongo" (colecciones con prefijo crm_demo_, utiles en Vercel donde hay varias instancias).
export function demoStoreKind(): "memory" | "mongo" {
  return process.env.CRM_DEMO_STORE?.trim().toLowerCase() === "mongo" ? "mongo" : "memory";
}

export type CrmModeInfo = {
  demo: boolean;
  label: string | null;
};

export function crmModeInfo(): CrmModeInfo {
  const demo = isCrmDemoMode();
  return { demo, label: demo ? "Modo prototipo" : null };
}
