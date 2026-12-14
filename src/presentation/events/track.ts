"use client";

/**
 * Medición de las páginas públicas (/e y /p): avisa una visita o un clic en el botón, con el canal
 * por el que llegó (?ref=whatsapp...). El id del navegador es al azar y el servidor lo guarda cifrado.
 */

let memoryId: string | null = null;

function visitorId() {
  try {
    const saved = window.localStorage.getItem("zs_vid");
    if (saved) return saved;
    const fresh = window.crypto?.randomUUID?.() ?? `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    window.localStorage.setItem("zs_vid", fresh);
    return fresh;
  } catch {
    // Navegación privada o almacenamiento bloqueado: un id solo para esta visita.
    memoryId ??= `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    return memoryId;
  }
}

export function trackPublic(type: "event" | "promotion" | "landing", slug: string, kind: "view" | "cta", ref: string | null) {
  try {
    const body = JSON.stringify({ type, slug, kind, ref, visitor: visitorId() });
    if (navigator.sendBeacon?.("/api/public/track", new Blob([body], { type: "application/json" }))) return;
    void fetch("/api/public/track", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  } catch {
    // La medición nunca debe romper la página.
  }
}
