/**
 * F-048 · Bloques de una landing armada con el editor. Todo es texto plano (se dibuja como texto, nunca como HTML),
 * las imágenes solo vienen de la subida de la clínica (Cloudinary) y los botones llevan a destinos conocidos.
 * `cleanBlocks` valida lo que manda el editor antes de guardarlo; `parseBlocks` lee lo guardado sin confiar en él.
 */

export const LANDING_MAX_BLOCKS = 25;
const MAX_ITEMS = 12;
const TITLE = 120;
const SHORT = 200;
const LONG = 2000;

export type CtaTarget = "booking" | "whatsapp" | "phone" | "url";

export type LandingBlock =
  | { kind: "hero"; title: string; subtitle: string; imageUrl: string | null }
  | { kind: "text"; title: string; body: string }
  | { kind: "benefits"; title: string; items: string[] }
  | { kind: "image"; url: string; caption: string }
  | { kind: "faq"; title: string; items: { q: string; a: string }[] }
  | { kind: "testimonial"; quote: string; author: string }
  | { kind: "cta"; label: string; target: CtaTarget; url: string | null; note: string };

export type LandingBlockKind = LandingBlock["kind"];

export const BLOCK_LABEL: Record<LandingBlockKind, string> = {
  hero: "Portada",
  text: "Texto",
  benefits: "Beneficios",
  image: "Imagen",
  faq: "Preguntas frecuentes",
  testimonial: "Testimonio",
  cta: "Botón",
};

export const CTA_LABEL: Record<CtaTarget, string> = {
  booking: "Reserva online de la clínica",
  whatsapp: "WhatsApp de la clínica",
  phone: "Llamar a la clínica",
  url: "Otro enlace (https://)",
};

export class LandingError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 = 400,
  ) {
    super(message);
  }
}

/** Imagen subida por la clínica (la misma regla que las portadas de eventos y promociones). */
export const isLandingImage = (url: string) => /^https:\/\/res\.cloudinary\.com\/[^\s"'<>]+$/.test(url);
const isHttps = (url: string) => /^https:\/\/[^\s"'<>]+$/i.test(url) && url.length <= 500;

/** Bloque nuevo con textos de ejemplo, para el botón «Agregar». */
export function emptyBlock(kind: LandingBlockKind): LandingBlock {
  switch (kind) {
    case "hero":
      return { kind, title: "Título de tu página", subtitle: "Una frase que explique la oferta o el tratamiento.", imageUrl: null };
    case "text":
      return { kind, title: "", body: "Cuenta aquí lo importante." };
    case "benefits":
      return { kind, title: "Por qué elegirnos", items: ["Primer beneficio", "Segundo beneficio"] };
    case "image":
      return { kind, url: "", caption: "" };
    case "faq":
      return { kind, title: "Preguntas frecuentes", items: [{ q: "¿Cuánto dura?", a: "Escribe la respuesta." }] };
    case "testimonial":
      return { kind, quote: "Lo que dijo un paciente (con su permiso).", author: "Nombre del paciente" };
    case "cta":
      return { kind, label: "Reservar hora", target: "booking", url: null, note: "" };
  }
}

/** Plantilla inicial de una landing nueva. */
export function starterBlocks(title: string): LandingBlock[] {
  return [{ ...emptyBlock("hero"), title } as LandingBlock, emptyBlock("benefits"), emptyBlock("cta")];
}

const str = (v: unknown, max: number, field: string, required = false): string => {
  const t = typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "";
  if (required && !t) throw new LandingError(`Completa ${field}.`);
  if (t.length > max) throw new LandingError(`${field[0].toUpperCase()}${field.slice(1)} puede tener hasta ${max} caracteres.`);
  return t;
};

const list = (v: unknown, field: string): unknown[] => {
  if (!Array.isArray(v)) return [];
  if (v.length > MAX_ITEMS) throw new LandingError(`${field} puede tener hasta ${MAX_ITEMS} elementos.`);
  return v;
};

function cleanBlock(raw: unknown, n: number): LandingBlock {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const where = `el bloque ${n}`;
  switch (b.kind) {
    case "hero": {
      const imageUrl = str(b.imageUrl, 500, `la imagen del bloque ${n}`) || null;
      if (imageUrl && !isLandingImage(imageUrl)) throw new LandingError(`La imagen del bloque ${n} no es válida: súbela desde el editor.`);
      return { kind: "hero", title: str(b.title, TITLE, `el título del bloque ${n}`, true), subtitle: str(b.subtitle, SHORT * 2, `el subtítulo del bloque ${n}`), imageUrl };
    }
    case "text":
      return { kind: "text", title: str(b.title, TITLE, `el título del bloque ${n}`), body: str(b.body, LONG, `el texto del bloque ${n}`, true) };
    case "benefits": {
      const items = list(b.items, `La lista del bloque ${n}`).map((x) => str(x, SHORT, `un beneficio del bloque ${n}`)).filter(Boolean);
      if (!items.length) throw new LandingError(`Agrega al menos un beneficio en ${where}.`);
      return { kind: "benefits", title: str(b.title, TITLE, `el título del bloque ${n}`), items };
    }
    case "image": {
      const url = str(b.url, 500, `la imagen del bloque ${n}`, true);
      if (!isLandingImage(url)) throw new LandingError(`La imagen del bloque ${n} no es válida: súbela desde el editor.`);
      return { kind: "image", url, caption: str(b.caption, SHORT, `el pie de foto del bloque ${n}`) };
    }
    case "faq": {
      const items = list(b.items, `Las preguntas del bloque ${n}`)
        .map((x) => {
          const it = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
          return { q: str(it.q, SHORT, `una pregunta del bloque ${n}`), a: str(it.a, LONG / 2, `una respuesta del bloque ${n}`) };
        })
        .filter((x) => x.q || x.a);
      if (!items.length) throw new LandingError(`Agrega al menos una pregunta en ${where}.`);
      if (items.some((x) => !x.q || !x.a)) throw new LandingError(`Cada pregunta del bloque ${n} necesita su respuesta.`);
      return { kind: "faq", title: str(b.title, TITLE, `el título del bloque ${n}`), items };
    }
    case "testimonial":
      return { kind: "testimonial", quote: str(b.quote, LONG / 2, `el testimonio del bloque ${n}`, true), author: str(b.author, TITLE, `el autor del bloque ${n}`) };
    case "cta": {
      const target = (["booking", "whatsapp", "phone", "url"] as const).find((t) => t === b.target);
      if (!target) throw new LandingError(`Elige a dónde lleva el botón del bloque ${n}.`);
      const url = target === "url" ? str(b.url, 500, `el enlace del bloque ${n}`, true) : null;
      if (url && !isHttps(url)) throw new LandingError(`El enlace del botón del bloque ${n} tiene que empezar con https://.`);
      return { kind: "cta", label: str(b.label, 60, `el texto del botón del bloque ${n}`, true), target, url, note: str(b.note, SHORT, `la nota del bloque ${n}`) };
    }
    default:
      throw new LandingError(`No reconocemos el tipo del bloque ${n}.`);
  }
}

/** Valida y limpia los bloques que manda el editor. Lanza LandingError con un mensaje para mostrar. */
export function cleanBlocks(input: unknown): LandingBlock[] {
  if (!Array.isArray(input)) throw new LandingError("Los bloques no son válidos.");
  if (input.length === 0) throw new LandingError("Agrega al menos un bloque.");
  if (input.length > LANDING_MAX_BLOCKS) throw new LandingError(`Una página puede tener hasta ${LANDING_MAX_BLOCKS} bloques.`);
  return input.map((b, i) => cleanBlock(b, i + 1));
}

/** Lee bloques guardados sin confiar en ellos: los que no pasan la validación se omiten. */
export function parseBlocks(stored: unknown): LandingBlock[] {
  if (!Array.isArray(stored)) return [];
  const out: LandingBlock[] = [];
  stored.slice(0, LANDING_MAX_BLOCKS).forEach((b, i) => {
    try {
      out.push(cleanBlock(b, i + 1));
    } catch {
      // Un bloque dañado no rompe la página.
    }
  });
  return out;
}

/** Destino real de un botón según los datos públicos de la clínica (null si la clínica no lo tiene). */
export function ctaHref(block: Extract<LandingBlock, { kind: "cta" }>, clinic: { bookingUrl: string | null; phone: string | null; whatsapp: string | null }): string | null {
  const digits = (v: string | null) => (v ?? "").replace(/[^\d+]/g, "");
  switch (block.target) {
    case "booking":
      return clinic.bookingUrl;
    case "whatsapp": {
      const n = digits(clinic.whatsapp ?? clinic.phone).replace(/^\+/, "");
      return n.length >= 8 ? `https://wa.me/${n}` : null;
    }
    case "phone": {
      const n = digits(clinic.phone);
      return n.length >= 8 ? `tel:${n}` : null;
    }
    case "url":
      return block.url && isHttps(block.url) ? block.url : null;
  }
}
