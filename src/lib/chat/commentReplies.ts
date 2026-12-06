import { isBookingKeyword, requestsBooking } from "./bookingComments";

/**
 * Respuestas a comentarios de Instagram (adaptado de OpenReply, MIT, github.com/diwennee/openreply).
 * Alguien comenta una palabra clave en una publicación y la sede le responde por DM privado
 * (y opcionalmente con un comentario público). Funciones puras: no envían nada ni leen la base.
 */

export type CommentCampaign = {
  id: string;
  name: string;
  enabled: boolean;
  /** Publicaciones donde aplica. Vacío = todas las publicaciones de la cuenta. */
  mediaIds: string[];
  keywords: string[];
  /** true: "info" no coincide con "informacion". false: coincide si aparece en cualquier parte. */
  wholeWord: boolean;
  /** Mensaje privado. Admite {usuario}. */
  dmText: string;
  /** Respuestas públicas bajo el comentario (se elige una). Vacío = no comenta en público. */
  publicReplies: string[];
};

export type CommentRepliesConfig = {
  enabled: boolean;
  /** Tope de envíos por hora y por sede. Meta permite hasta 750 respuestas privadas por hora. */
  hourlyLimit: number;
  campaigns: CommentCampaign[];
};

export const META_PRIVATE_REPLY_HOURLY_CAP = 750;
export const MAX_CAMPAIGNS = 30;
export const MAX_KEYWORDS = 20;

export const EMPTY_COMMENT_CONFIG: CommentRepliesConfig = { enabled: false, hourlyLimit: 200, campaigns: [] };

// ---------- Comparación de palabras clave ----------

const EMOJI =
  new RegExp(String.raw`[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FAFF}\u{200D}\u{20E3}]`, "gu");

const COMBINING_MARK = new RegExp(String.raw`\p{M}`, "u");
const LATIN_LETTER = new RegExp(String.raw`\p{Script=Latin}`, "u");
const NON_WORD_CHARACTERS = new RegExp(String.raw`[^\p{L}\p{N}\p{M}\s]`, "gu");

/**
 * Quita tildes solo en letras latinas ("PRECIO" = "precío"), sin romper otros alfabetos.
 * Mismo criterio que OpenReply: una marca combinada hereda el alfabeto de la letra anterior.
 */
export function foldLatinDiacritics(text: string): string {
  let out = "";
  let baseIsLatin = false;
  for (const char of text.normalize("NFD")) {
    if (COMBINING_MARK.test(char)) {
      if (!baseIsLatin) out += char;
      continue;
    }
    baseIsLatin = LATIN_LETTER.test(char);
    out += char;
  }
  return out.normalize("NFC");
}

/** Deja solo letras, números y espacios simples, en minúsculas y sin tildes. */
export function cleanForMatch(text: string): string {
  const stripped = text
    .replace(EMOJI, " ")
    .replace(NON_WORD_CHARACTERS, " ")
    .replace(/\s+/g, " ")
    .trim();
  return foldLatinDiacritics(stripped).toLowerCase();
}

const STANDALONE_KEYWORDS = new Set(["info", "informacion", "precio", "precios", "valor", "valores", "promo", "promocion", "descuento", "contacto"]);

/** Enter, comas, líneas y listas reconocibles sin separador. Una frase libre se conserva entera. */
export function parseKeywordInput(value: string): string[] {
  return value.split(/[,;\r\n]+/).flatMap((part) => {
    const phrase = part.trim();
    if (!phrase) return [];
    const words = phrase.split(/\s+/);
    const canSplit = words.length > 1 && words.every((token) => {
      const word = cleanForMatch(token);
      return isBookingKeyword(word) || STANDALONE_KEYWORDS.has(word);
    });
    if (canSplit && !/^(?:agendar|reservar) (?:hora|cita|turno)s?$/.test(cleanForMatch(phrase))) return words;
    return [phrase];
  });
}

/** Reutiliza el comentario normalizado cuando compiten varias campañas por la misma publicación. */
function keywordMatcher(text: string) {
  const body = cleanForMatch(text);
  let booking: boolean | undefined;
  return (keywords: string[], wholeWord: boolean) => {
    if (!body) return null;
    let bookingKeyword: string | null = null;
    for (const keyword of keywords) {
      const word = cleanForMatch(keyword);
      if (!word) continue;
      const appointment = isBookingKeyword(word);
      if (appointment) {
        booking ??= text.split(/[.!?;,\n]+|\bpero\b/i).some((clause) => requestsBooking(cleanForMatch(clause)));
        if (!booking) continue;
        bookingKeyword ??= keyword;
      }
      // Se conserva el término configurado, con preferencia por una coincidencia explícita.
      // Los términos de agenda siempre tienen límites: «hora» dentro de «ahora» no pide una cita.
      const directlyMatches = wholeWord || appointment
        ? (" " + body + " ").includes(" " + word + " ")
        : body.includes(word);
      if (directlyMatches) return { keyword, direct: true };
    }
    return bookingKeyword ? { keyword: bookingKeyword, direct: false } : null;
  };
}

export function matchKeyword(text: string, keywords: string[], wholeWord: boolean): string | null {
  return keywordMatcher(text ?? "")(keywords, wholeWord)?.keyword ?? null;
}

/**
 * Elige la campaña que responde a un comentario. Gana la que apunta a esa publicación sobre la
 * que aplica a todas. mediaIds trae el id de la publicación y, si el comentario fue en un anuncio,
 * también el de la publicación original (los anuncios tienen su propio id).
 */
export function pickCampaign(
  text: string,
  mediaIds: string[],
  config: CommentRepliesConfig
): { campaign: CommentCampaign; keyword: string } | null {
  if (!config.enabled) return null;
  const active = config.campaigns.filter((c) => c.enabled && c.keywords.length > 0 && c.dmText.trim());
  const specific = active.filter((c) => c.mediaIds.length > 0 && c.mediaIds.some((id) => mediaIds.includes(id)));
  const general = active.filter((c) => c.mediaIds.length === 0);
  const match = keywordMatcher(text);
  for (const campaigns of [specific, general]) {
    let inferred: { campaign: CommentCampaign; keyword: string } | null = null;
    for (const campaign of campaigns) {
      const hit = match(campaign.keywords, campaign.wholeWord);
      if (!hit) continue;
      if (hit.direct) return { campaign, keyword: hit.keyword };
      inferred ??= { campaign, keyword: hit.keyword };
    }
    if (inferred) return inferred;
  }
  return null;
}

/** Reemplaza {usuario} (o {username}, como en OpenReply) por @usuario. Sin usuario queda vacío. */
export function renderTemplate(template: string, username: string | null): string {
  const handle = username ? `@${username.replace(/^@/, "")}` : "";
  return template
    .replace(/\{(usuario|username)\}/gi, handle)
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.!?])/g, "$1")
    .trim()
    .slice(0, 1000);
}

/** Elige una respuesta pública de la lista, estable por comentario (para que un reintento no cambie el texto). */
export function pickPublicReply(options: string[], commentId: string): string | null {
  const list = options.map((o) => o.trim()).filter(Boolean);
  if (list.length === 0) return null;
  let hash = 0;
  for (const ch of commentId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return list[hash % list.length];
}

// ---------- Lectura segura de la configuración guardada ----------

function str(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function strList(value: unknown, maxItems: number, maxLen: number) {
  return Array.isArray(value)
    ? value.map((v) => str(v, maxLen)).filter(Boolean).slice(0, maxItems)
    : [];
}

/** Lee la configuración de la base. Si está mal formada devuelve la vacía (no responde nada). */
export function parseCommentRepliesConfig(value: unknown): CommentRepliesConfig {
  if (!value || typeof value !== "object") return EMPTY_COMMENT_CONFIG;
  const v = value as Record<string, unknown>;
  const limit = Number(v.hourlyLimit);
  const campaigns = Array.isArray(v.campaigns)
    ? v.campaigns
        .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === "object")
        .map((c, i) => ({
          id: str(c.id, 40) || `c${i + 1}`,
          name: str(c.name, 80) || `Campaña ${i + 1}`,
          enabled: c.enabled === true,
          mediaIds: strList(c.mediaIds, 50, 32).filter((id) => /^\d{1,32}$/.test(id)),
          keywords: strList(c.keywords, MAX_KEYWORDS, 60),
          wholeWord: c.wholeWord !== false,
          dmText: str(c.dmText, 1000),
          publicReplies: strList(c.publicReplies, 5, 300),
        }))
        .slice(0, MAX_CAMPAIGNS)
    : [];
  return {
    enabled: v.enabled === true,
    hourlyLimit:
      Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), META_PRIVATE_REPLY_HOURLY_CAP) : EMPTY_COMMENT_CONFIG.hourlyLimit,
    campaigns,
  };
}
