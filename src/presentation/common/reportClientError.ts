/** P1 #9 · Manda un error de la pantalla al monitoreo (una vez por error y sin bloquear nada). */
const sent = new Set<string>();

export function reportClientError(error: Error & { digest?: string }) {
  try {
    const key = `${error.name}:${error.message}:${error.digest ?? ""}`;
    if (sent.has(key)) return;
    sent.add(key);
    const body = JSON.stringify({
      name: error.name,
      message: String(error.message ?? "").slice(0, 2000),
      stack: String(error.stack ?? "").slice(0, 8000),
      path: window.location.pathname,
      digest: error.digest,
    });
    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/monitoring/client-error", new Blob([body], { type: "application/json" }));
    } else {
      void fetch("/api/monitoring/client-error", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true });
    }
  } catch {
    // El monitoreo nunca rompe la pantalla.
  }
}
