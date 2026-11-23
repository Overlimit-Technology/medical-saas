"use client";

import { useEffect } from "react";
import { brandTokens, isHexColor, DEFAULT_BRAND_COLOR } from "@/lib/brandColor";

export const BRAND_CHANGE_EVENT = "zs-brand-change";

/** Avisa a la app que la clínica cambió su color (para verlo al tiro, sin recargar). */
export const announceBrandColor = (hex: string | null) =>
  window.dispatchEvent(new CustomEvent<string | null>(BRAND_CHANGE_EVENT, { detail: hex }));

const STYLE_ID = "zs-clinic-brand";

function applyBrand(hex: string | null) {
  const existing = document.getElementById(STYLE_ID);
  if (!isHexColor(hex) || hex.toLowerCase() === DEFAULT_BRAND_COLOR) {
    existing?.remove();
    return;
  }
  const tokens = brandTokens(hex);
  const light = Object.entries(tokens)
    .map(([k, v]) => `${k}: ${v};`)
    .join(" ");
  // En modo oscuro solo cambia el acento de fondo; los tonos de texto oscuros se mantienen legibles.
  const css = `:root:not([data-theme="dark"]) { ${light} } :root[data-theme="dark"] { --rd-accent: ${tokens["--rd-accent"]}; }`;
  const el = existing ?? Object.assign(document.createElement("style"), { id: STYLE_ID });
  el.textContent = css;
  if (!existing) document.head.appendChild(el);
}

/**
 * Aplica el color de marca de la sede activa a los botones y acentos de la app
 * (tokens accent de Tailwind). Si la sede no eligió color, queda el turquesa de Zensya.
 */
export default function ClinicBrandTheme() {
  useEffect(() => {
    let alive = true;
    fetch("/api/clinic-profile", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { brandColor?: string | null } | null) => {
        if (alive) applyBrand(data?.brandColor ?? null);
      })
      .catch(() => {});
    const onChange = (e: Event) => applyBrand((e as CustomEvent<string | null>).detail);
    window.addEventListener(BRAND_CHANGE_EVENT, onChange);
    return () => {
      alive = false;
      window.removeEventListener(BRAND_CHANGE_EVENT, onChange);
    };
  }, []);

  return null;
}
