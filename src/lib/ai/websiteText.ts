/**
 * IA12 (F-074) · Texto del sitio web de la sede para que la IA responda con sus datos. Funciones puras: el
 * servidor descarga las páginas (`safeGet`) y aquí se limpian. No se ejecuta nada de la página.
 */

export const WEBSITE_KNOWLEDGE_MAX = 8_000;
const PAGE_MAX = 3_500;
export const WEBSITE_EXTRA_PAGES = 4;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", uuml: "ü", iexcl: "¡", iquest: "¿", ordm: "º", ordf: "ª", deg: "°", middot: "·", hellip: "…", ndash: "–", mdash: "—", laquo: "«", raquo: "»" };

export function decodeEntities(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[code] ?? m;
  });
}

/** Título, descripción y texto visible de una página HTML, en líneas cortas y sin repetir. */
export function htmlToText(html: string, max = PAGE_MAX): string {
  const title = decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const description = decodeEntities(
    html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i)?.[1] ??
      html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i)?.[1] ??
      "",
  ).trim();
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|head|form|button|select)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|li|h[1-6]|tr|header|footer|main|nav|ul|ol|table|address|dd|dt)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<[^>]+>/g, " ");
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const raw of decodeEntities(body).split("\n")) {
    const line = raw.replace(/[ \t\u00a0]+/g, " ").trim();
    const key = line.toLowerCase();
    if (line.replace(/^-\s*/, "").length < 3 || seen.has(key)) continue;
    seen.add(key);
    lines.push(line);
  }
  const head = [title, description && description !== title ? description : ""].filter(Boolean);
  return clip([...head, ...lines.filter((l) => !head.includes(l))].join("\n"), max);
}

const INFO = /servicio|tratamiento|prestaci|especialidad|precio|arancel|valor|tarifa|contacto|ubicaci|donde|nosotros|equipo|profesional|staff|faq|pregunta|horario|convenio|previsi|isapre|fonasa|pago|reserva|agenda/i;

/** Hasta `limit` enlaces del mismo sitio que suelen tener la información útil (servicios, precios, contacto…). */
export function infoLinks(html: string, baseUrl: string, limit = WEBSITE_EXTRA_PAGES): string[] {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>([normalize(base)]);
  for (const m of Array.from(html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi))) {
    let url: URL;
    try {
      url = new URL(decodeEntities(m[1]), base);
    } catch {
      continue;
    }
    if (url.origin !== base.origin || !/^https?:$/.test(url.protocol)) continue;
    if (/\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|mp4|mp3)$/i.test(url.pathname)) continue;
    const text = m[2].replace(/<[^>]+>/g, " ");
    if (!INFO.test(url.pathname) && !INFO.test(text)) continue;
    const key = normalize(url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(url.origin + url.pathname + url.search);
    if (out.length >= limit) break;
  }
  return out;
}

const normalize = (u: URL) => (u.origin + u.pathname).replace(/\/+$/, "").toLowerCase();

/** Une las páginas leídas en un solo texto con su ruta, sin pasar del máximo. */
export function joinPages(pages: Array<{ url: string; text: string }>, max = WEBSITE_KNOWLEDGE_MAX) {
  const parts = pages
    .filter((p) => p.text.trim())
    .map((p) => {
      let path = "/";
      try {
        path = new URL(p.url).pathname || "/";
      } catch {
        /* se deja «/» */
      }
      return `## Página ${path}\n${p.text.trim()}`;
    });
  return clip(parts.join("\n\n"), max);
}

function clip(s: string, max: number) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const lastBreak = cut.lastIndexOf("\n");
  return (lastBreak > max * 0.6 ? cut.slice(0, lastBreak) : cut).trimEnd() + "\n…";
}
