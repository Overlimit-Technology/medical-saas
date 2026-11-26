"use client";

import { useEffect, useSyncExternalStore } from "react";
import { BRAND_CSS_KEY as CSS_KEY, BRAND_LOGO_KEY as LOGO_KEY, BRAND_STYLE_ID as STYLE_ID, brandCss } from "@/lib/brandColor";

export const BRAND_CHANGE_EVENT = "zs-brand-change";
const LOGO_CHANGE_EVENT = "zs-brand-logo-change";

function writeCache(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* modo privado o sin espacio: la marca se aplica igual, solo que después de cargar */
  }
}

/** Avisa a la app que la clínica cambió su color (para verlo al tiro, sin recargar). */
export const announceBrandColor = (hex: string | null) =>
  window.dispatchEvent(new CustomEvent<string | null>(BRAND_CHANGE_EVENT, { detail: hex }));

/** Avisa que la clínica cambió (o quitó) su logo, para la barra lateral y el header. */
export const announceBrandLogo = (url: string | null) => {
  writeCache(LOGO_KEY, url);
  window.dispatchEvent(new Event(LOGO_CHANGE_EVENT));
};

function applyBrand(hex: string | null) {
  const css = brandCss(hex);
  writeCache(CSS_KEY, css || null);
  const existing = document.getElementById(STYLE_ID);
  if (!css) {
    existing?.remove();
    return;
  }
  const el = existing ?? Object.assign(document.createElement("style"), { id: STYLE_ID });
  el.textContent = css;
  if (!existing) document.head.appendChild(el);
}

function readLogo(): string | null {
  try {
    return localStorage.getItem(LOGO_KEY);
  } catch {
    return null;
  }
}

function subscribeLogo(cb: () => void) {
  window.addEventListener(LOGO_CHANGE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(LOGO_CHANGE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** Logo de la clínica activa, o null para mostrar el de Zensya. */
export function useClinicLogo(): string | null {
  return useSyncExternalStore(subscribeLogo, readLogo, () => null);
}

const safeLogo = (url: string | null | undefined) =>
  url && (/^https:\/\//.test(url) || url.startsWith("data:image/")) ? url : null;

/**
 * Aplica la marca de la sede activa a toda la app: el color (tokens accent y sus tonos derivados,
 * que usan botones, íconos, gráficos, menú y el difuminado del fondo) y el logo de la barra.
 * Si la sede no eligió color, queda el turquesa de Zensya.
 */
export default function ClinicBrandTheme() {
  useEffect(() => {
    let alive = true;
    fetch("/api/clinic-profile", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { brandColor?: string | null; logoUrl?: string | null } | null) => {
        if (!alive || !data) return;
        applyBrand(data.brandColor ?? null);
        const logo = safeLogo(data.logoUrl);
        if (logo !== readLogo()) announceBrandLogo(logo);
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

/**
 * Logo de la barra: el de la clínica si subió uno; si no, el símbolo de Zensya teñido con el color
 * de la clínica (con el turquesa por defecto se ve igual que el original).
 */
export function ClinicMark({ size, logoSize = size }: { size: number; logoSize?: number }) {
  const logo = useClinicLogo();
  if (logo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={logo} alt="" width={logoSize} height={logoSize} className="block object-contain" style={{ width: logoSize, height: logoSize }} />
    );
  }
  const mask = "url(/portal/zensya-logo.svg) center / contain no-repeat";
  return (
    <span
      role="img"
      aria-label="Zensya"
      className="block bg-accent"
      style={{ width: size, height: Math.round((size * 89) / 90), WebkitMask: mask, mask }}
    />
  );
}
