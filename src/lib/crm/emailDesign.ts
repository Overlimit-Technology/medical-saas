import { z } from "zod";

/**
 * Diseño de un correo de campaña (D-178): bloques en orden y estilos. El mismo `renderEmail` dibuja el
 * lienzo del editor, la vista previa y el correo que se envía, así lo que se ve es lo que llega.
 * Todo el texto se escapa; los enlaces solo aceptan http(s), mailto y tel. No hay bloque de HTML libre.
 */

export const BLOCK_TYPES = ["heading", "text", "button", "image", "divider", "spacer", "columns", "social", "logo", "review", "video"] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];
const align = z.enum(["left", "center", "right"]).default("left");
const t = (max: number) => z.string().max(max).default("");
const bid = z.string().regex(/^[a-z0-9_-]{1,40}$/i);

export const blockSchema = z.discriminatedUnion("type", [
  z.object({ id: bid, type: z.literal("heading"), text: t(200), level: z.union([z.literal(1), z.literal(2)]).default(1), align }),
  z.object({ id: bid, type: z.literal("text"), text: t(5000), align }),
  z.object({ id: bid, type: z.literal("button"), label: t(60), url: t(1000), align: align.default("center") }),
  z.object({ id: bid, type: z.literal("image"), url: t(1000), alt: t(200), link: t(1000), cta: t(60), width: z.number().int().min(20).max(100).default(100), align: align.default("center") }),
  z.object({ id: bid, type: z.literal("divider") }),
  z.object({ id: bid, type: z.literal("spacer"), height: z.number().int().min(4).max(120).default(24) }),
  z.object({ id: bid, type: z.literal("columns"), left: t(2000), right: t(2000) }),
  z.object({ id: bid, type: z.literal("social"), instagram: t(300), facebook: t(300), whatsapp: t(40), tiktok: t(300), web: t(300), align: align.default("center") }),
  z.object({ id: bid, type: z.literal("logo"), align: align.default("center"), width: z.number().int().min(40).max(240).default(96) }),
  z.object({ id: bid, type: z.literal("review"), label: t(60), align: align.default("center") }),
  z.object({ id: bid, type: z.literal("video"), url: t(1000), label: t(80) }),
]);
export type EmailBlock = z.infer<typeof blockSchema>;

export const FONTS = ["Arial", "Helvetica", "Georgia", "Verdana", "Trebuchet MS"] as const;
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
export const stylesSchema = z.object({
  pageBg: color.default("#eef3f6"),
  bodyBg: color.default("#ffffff"),
  width: z.number().int().min(400).max(760).default(600),
  font: z.enum(FONTS).default("Arial"),
  fontSize: z.number().int().min(12).max(20).default(15),
  headingColor: color.default("#0d1b2a"),
  textColor: color.default("#334155"),
  linkColor: color.default("#0f8f9c"),
  buttonBg: color.default("#50c9d5"),
  buttonText: color.default("#0d1b2a"),
  // 999 = píldora (el valor por defecto); el control de Estilos va de 0 a 40 y muestra «píldora» desde 40.
  buttonRadius: z.number().int().min(0).max(999).default(999),
});
export type EmailStyles = z.infer<typeof stylesSchema>;

export const designSchema = z.object({ blocks: z.array(blockSchema).max(60).default([]), styles: stylesSchema.default(() => stylesSchema.parse({})) });
export type EmailDesign = z.infer<typeof designSchema>;

export const BLOCK_LABEL: Record<BlockType, string> = {
  heading: "Título",
  text: "Texto",
  button: "Botón",
  image: "Imagen",
  divider: "Separador",
  spacer: "Espacio",
  columns: "Dos columnas",
  social: "Redes sociales",
  logo: "Logo",
  review: "Pedir reseña",
  video: "Video",
};

const nid = () => `b_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export function newBlock(type: BlockType): EmailBlock {
  const id = nid();
  switch (type) {
    case "heading":
      return { id, type, text: "Un título claro", level: 1, align: "left" };
    case "text":
      return { id, type, text: "Hola {{nombre}},\n\nEscribe aquí tu mensaje. Usa **negrita**, *cursiva* o [un enlace](https://).", align: "left" };
    case "button":
      return { id, type, label: "Agendar hora", url: "https://", align: "center" };
    case "image":
      return { id, type, url: "", alt: "", link: "", cta: "", width: 100, align: "center" };
    case "divider":
      return { id, type };
    case "spacer":
      return { id, type, height: 24 };
    case "columns":
      return { id, type, left: "**Columna izquierda**\nTexto breve.", right: "**Columna derecha**\nTexto breve." };
    case "social":
      return { id, type, instagram: "", facebook: "", whatsapp: "", tiktok: "", web: "", align: "center" };
    case "logo":
      return { id, type, align: "center", width: 96 };
    case "review":
      return { id, type, label: "Déjanos tu reseña en Google", align: "center" };
    case "video":
      return { id, type, url: "https://", label: "Ver el video" };
  }
}

export const defaultDesign = (): EmailDesign => ({
  styles: stylesSchema.parse({}),
  blocks: [newBlock("logo"), newBlock("heading"), newBlock("text"), newBlock("button")],
});

// ─── Render ──────────────────────────────────────────────────────────────────
export type RenderContext = {
  clinicName: string;
  logoUrl?: string | null;
  reviewUrl?: string | null;
  name?: string;
  preheader?: string;
  unsubscribeUrl?: string;
  openPixelUrl?: string;
  /** Envuelve cada enlace para contar clics. */
  track?: (url: string) => string;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
/** Solo http(s), mailto y tel; lo demás queda sin enlace. */
export function safeUrl(u: string): string | null {
  const v = u.trim();
  if (/^mailto:[^\s]+$/i.test(v) || /^tel:\+?[0-9\s-]+$/i.test(v)) return v;
  try {
    const url = new URL(v);
    if ((url.protocol === "https:" || url.protocol === "http:") && url.hostname) return url.href;
  } catch {
    /* no es una dirección */
  }
  return null;
}

/** Variables que se pueden usar en asunto y textos, con un ejemplo para la vista previa. */
export const EMAIL_VARIABLES = [
  { token: "{{nombre}}", hint: "Primer nombre de quien recibe", sample: "María" },
  { token: "{{nombre_completo}}", hint: "Nombre y apellido de quien recibe", sample: "María José Pérez" },
  { token: "{{clinica}}", hint: "Nombre de la sede", sample: "tu clínica" },
] as const;

/** Reemplaza las variables con los datos de quien recibe (o los de ejemplo en la vista previa). */
export function fillVars(s: string, ctx: { name?: string; clinicName: string }) {
  const full = (ctx.name ?? "").trim().replace(/\s+/g, " ");
  return s
    .replace(/\{\{\s*nombre_completo\s*\}\}/gi, full)
    .replace(/\{\{\s*nombre\s*\}\}/gi, full.split(" ")[0] || "")
    .replace(/\{\{\s*clinica\s*\}\}/gi, ctx.clinicName);
}
const vars = fillVars;

function inline(raw: string, ctx: RenderContext, st: EmailStyles) {
  let h = esc(vars(raw, ctx));
  h = h.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => {
    const u = safeUrl(href.replace(/&amp;/g, "&"));
    return u ? `<a href="${esc(ctx.track ? ctx.track(u) : u)}" style="color:${st.linkColor};text-decoration:underline">${label}</a>` : label;
  });
  h = h.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  return h.replace(/\n/g, "<br/>");
}

function button(label: string, url: string | null, al: string, ctx: RenderContext, st: EmailStyles) {
  const href = url ? esc(ctx.track ? ctx.track(url) : url) : "#";
  return `<div style="text-align:${al};padding:8px 0"><a href="${href}" style="display:inline-block;background:${st.buttonBg};color:${st.buttonText};text-decoration:none;font-weight:700;font-size:${st.fontSize}px;padding:13px 26px;border-radius:${st.buttonRadius}px">${esc(vars(label, ctx)) || "Botón"}</a></div>`;
}

/** HTML de un bloque (sin el marco del correo). */
export function renderBlock(b: EmailBlock, ctx: RenderContext, st: EmailStyles): string {
  const p = (al: string) => `font-family:${st.font},Arial,sans-serif;font-size:${st.fontSize}px;line-height:1.6;color:${st.textColor};text-align:${al};margin:0`;
  switch (b.type) {
    case "heading":
      return `<h${b.level} style="font-family:${st.font},Arial,sans-serif;color:${st.headingColor};font-size:${b.level === 1 ? 26 : 20}px;line-height:1.25;margin:4px 0;text-align:${b.align}">${esc(vars(b.text, ctx)) || "&nbsp;"}</h${b.level}>`;
    case "text":
      return `<p style="${p(b.align)}">${inline(b.text, ctx, st) || "&nbsp;"}</p>`;
    case "button":
      return button(b.label, safeUrl(b.url), b.align, ctx, st);
    case "image": {
      const src = safeUrl(b.url);
      if (!src) return `<div style="border:1px dashed #cbd5e1;border-radius:12px;padding:28px;text-align:center;color:#94a3b8;font-family:Arial,sans-serif;font-size:13px">Imagen: pega la dirección de la imagen</div>`;
      const img = `<img src="${esc(src)}" alt="${esc(b.alt)}" style="max-width:100%;width:${b.width}%;height:auto;border:0;border-radius:12px;display:inline-block"/>`;
      const link = safeUrl(b.link);
      const pic = `<div style="text-align:${b.align}">${link ? `<a href="${esc(ctx.track ? ctx.track(link) : link)}">${img}</a>` : img}</div>`;
      // Botón de llamada a la acción bajo la imagen (p. ej. «Agendar hora»), al mismo enlace.
      return link && b.cta.trim() ? pic + button(b.cta, link, b.align, ctx, st) : pic;
    }
    case "divider":
      return `<hr style="border:0;border-top:1px solid #e2e8f0;margin:12px 0"/>`;
    case "spacer":
      return `<div style="height:${b.height}px;line-height:${b.height}px">&nbsp;</div>`;
    case "columns":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="50%" valign="top" style="padding-right:10px"><p style="${p("left")}">${inline(b.left, ctx, st)}</p></td><td width="50%" valign="top" style="padding-left:10px"><p style="${p("left")}">${inline(b.right, ctx, st)}</p></td></tr></table>`;
    case "social": {
      const items: Array<[string, string | null]> = [
        ["Instagram", safeUrl(b.instagram)],
        ["Facebook", safeUrl(b.facebook)],
        ["WhatsApp", b.whatsapp.replace(/\D/g, "").length >= 8 ? `https://wa.me/${b.whatsapp.replace(/\D/g, "")}` : null],
        ["TikTok", safeUrl(b.tiktok)],
        ["Sitio web", safeUrl(b.web)],
      ];
      const links = items.filter((x): x is [string, string] => Boolean(x[1])).map(([n, u]) => `<a href="${esc(ctx.track ? ctx.track(u) : u)}" style="color:${st.linkColor};font-weight:700;text-decoration:none;margin:0 8px">${n}</a>`);
      return `<p style="${p(b.align)};font-size:13px">${links.join(" · ") || "Agrega tus redes en el panel"}</p>`;
    }
    case "logo":
      return ctx.logoUrl && safeUrl(ctx.logoUrl)
        ? `<div style="text-align:${b.align}"><img src="${esc(ctx.logoUrl)}" alt="${esc(ctx.clinicName)}" style="width:${b.width}px;max-width:100%;height:auto;border:0"/></div>`
        : `<p style="${p(b.align)};font-weight:700;font-size:18px;color:${st.headingColor}">${esc(ctx.clinicName)}</p>`;
    case "review": {
      const u = ctx.reviewUrl ? safeUrl(ctx.reviewUrl) : null;
      return u ? button(b.label, u, b.align, ctx, st) : `<p style="${p(b.align)};color:#94a3b8;font-size:13px">Configura el enlace de reseñas en Reputación para mostrar este botón.</p>`;
    }
    case "video": {
      const u = safeUrl(b.url);
      return `<div style="text-align:center;padding:6px 0"><a href="${u ? esc(ctx.track ? ctx.track(u) : u) : "#"}" style="display:inline-block;background:#0d1b2a;color:#fff;text-decoration:none;font-family:Arial,sans-serif;font-weight:700;font-size:14px;padding:22px 34px;border-radius:14px">▶&nbsp; ${esc(b.label) || "Ver el video"}</a></div>`;
    }
  }
}

/** El correo completo (tablas para que lo respeten los clientes de correo). */
export function renderEmail(design: EmailDesign, ctx: RenderContext): string {
  const st = design.styles;
  const rows = design.blocks.map((b) => `<tr><td style="padding:6px 0">${renderBlock(b, ctx, st)}</td></tr>`).join("");
  const footer = ctx.unsubscribeUrl
    ? `<p style="font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#6b7a89;text-align:center;margin:18px 0 0">Recibes este correo porque aceptaste recibir novedades de ${esc(ctx.clinicName)}.<br/><a href="${esc(ctx.unsubscribeUrl)}" style="color:#6b7a89">Dejar de recibir estos correos</a></p>`
    : "";
  const pre = ctx.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(ctx.preheader)}</div>` : "";
  const pixel = ctx.openPixelUrl ? `<img src="${esc(ctx.openPixelUrl)}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px"/>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head><body style="margin:0;padding:0;background:${st.pageBg}">${pre}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${st.pageBg}"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:${st.width}px;background:${st.bodyBg};border-radius:18px"><tr><td style="padding:28px 32px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table></td></tr></table>${footer}</td></tr></table>${pixel}</body></html>`;
}

/** Texto plano del correo (para clientes sin HTML). */
export function renderText(design: EmailDesign, ctx: RenderContext): string {
  const strip = (s: string) => vars(s, ctx).replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
  const out: string[] = [];
  for (const b of design.blocks) {
    if (b.type === "heading" || b.type === "text") out.push(strip(b.text));
    else if (b.type === "button" && safeUrl(b.url)) out.push(`${b.label}: ${safeUrl(b.url)}`);
    else if (b.type === "columns") out.push(strip(b.left), strip(b.right));
    else if (b.type === "image" && b.cta.trim() && safeUrl(b.link)) out.push(`${vars(b.cta, ctx)}: ${safeUrl(b.link)}`);
    else if (b.type === "review" && ctx.reviewUrl) out.push(`${b.label}: ${ctx.reviewUrl}`);
    else if (b.type === "video" && safeUrl(b.url)) out.push(`${b.label}: ${safeUrl(b.url)}`);
  }
  if (ctx.unsubscribeUrl) out.push(`—\nRecibes este correo porque aceptaste recibir novedades de ${ctx.clinicName}.\nDejar de recibir estos correos: ${ctx.unsubscribeUrl}`);
  return out.filter(Boolean).join("\n\n");
}

/** Todas las direcciones a las que el correo puede llevar (para validar el contador de clics). */
export function designLinks(design: EmailDesign, reviewUrl?: string | null): Set<string> {
  const set = new Set<string>();
  const add = (u: string | null) => u && set.add(u);
  for (const b of design.blocks) {
    if (b.type === "button" || b.type === "video") add(safeUrl(b.url));
    if (b.type === "image") add(safeUrl(b.link));
    if (b.type === "social") [b.instagram, b.facebook, b.tiktok, b.web].forEach((u) => add(safeUrl(u)));
    if (b.type === "social" && b.whatsapp.replace(/\D/g, "").length >= 8) set.add(`https://wa.me/${b.whatsapp.replace(/\D/g, "")}`);
    if (b.type === "review" && reviewUrl) add(safeUrl(reviewUrl));
    const texts = b.type === "text" || b.type === "heading" ? [b.text] : b.type === "columns" ? [b.left, b.right] : [];
    for (const s of texts) for (const m of Array.from(s.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g))) add(safeUrl(m[1]));
  }
  return set;
}
