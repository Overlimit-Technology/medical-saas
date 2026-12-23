/** Llamadas y textos que comparten las pantallas de Inventario. */
export async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok || json?.ok === false) throw new Error(json?.error ?? "No se pudo guardar.");
  return json;
}
export const plural = (n: number, unit: string) => `${n.toLocaleString("es-CL")} ${unit}${n === 1 || unit === "ml" || unit === "g" ? "" : unit.endsWith("d") ? "es" : "s"}`;
export const messageOf = (e: unknown, fallback: string) => (e instanceof Error && e.message) || fallback;
/** Pide abrir «Se está acabando» desde cualquier pantalla (lo muestra la estructura base de la app). */
export const LOW_STOCK_EVENT = "zs-low-stock";
export const openLowStock = () => window.dispatchEvent(new Event(LOW_STOCK_EVENT));
