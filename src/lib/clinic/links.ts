/** Enlaces de la clínica escritos como habla la gente: «miclinica.cl» o «@miclinica» también valen. */

/** «miclinica.cl» → «https://miclinica.cl». */
export function webUrl(text: string): string {
  const t = text.trim().replace(/\s+/g, "");
  if (!t) return "";
  return /^https?:\/\//i.test(t) ? t : `https://${t.replace(/^\/+/, "")}`;
}

const SITE = { instagram: "instagram.com", facebook: "facebook.com", tiktok: "tiktok.com" } as const;
export type Social = keyof typeof SITE;

/** Acepta «@miclinica», «miclinica», «instagram.com/miclinica» o el enlace completo. */
export function socialUrl(kind: Social, text: string): string {
  const t = text.trim().replace(/\s+/g, "");
  if (!t) return "";
  if (/^https?:\/\//i.test(t)) return t;
  if (/^[\w-]+(\.[\w-]+)+\//.test(t)) return `https://${t}`;
  return `https://${SITE[kind]}/${kind === "tiktok" ? "@" : ""}${t.replace(/^@/, "")}`;
}

/** Cómo se muestra: «@miclinica» en vez del enlace completo. */
export function socialName(kind: Social, url: string): string {
  const m = url.match(/^https?:\/\/(?:www\.|m\.)?(?:instagram|facebook|tiktok)\.com\/@?([\w.-]+)\/?(?:\?.*)?$/i);
  if (!m) return url;
  return kind === "facebook" ? m[1] : `@${m[1]}`;
}
