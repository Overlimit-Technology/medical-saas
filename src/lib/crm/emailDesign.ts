import { z } from "zod";
import { fallbackLabel, keyOf, VAR_SPLIT, VAR_TOKEN } from "./emailVariables";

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
const pct = z.number().min(0).max(100);
/** Zona de la imagen que lleva a un enlace (en % de la imagen). */
const zoneSchema = z.object({ id: bid, x: pct, y: pct, w: z.number().min(1).max(100), h: z.number().min(1).max(100), url: t(1000), label: t(80) });
export type ImageZone = z.infer<typeof zoneSchema>;
/** Botón dibujado encima de la imagen: franja a la altura `y` (% del centro) y alineación. */
const overlaySchema = z.object({ label: t(60), url: t(1000), y: pct.default(80), align: align.default("center") });
export type ImageOverlay = z.infer<typeof overlaySchema>;

export const blockSchema = z.discriminatedUnion("type", [
  z.object({ id: bid, type: z.literal("heading"), text: t(200), level: z.union([z.literal(1), z.literal(2)]).default(1), align }),
  z.object({ id: bid, type: z.literal("text"), text: t(5000), align }),
  z.object({ id: bid, type: z.literal("button"), label: t(60), url: t(1000), align: align.default("center") }),
  z.object({ id: bid, type: z.literal("image"), url: t(1000), alt: t(200), link: t(1000), cta: t(60), width: z.number().int().min(20).max(100).default(100), align: align.default("center"),
    // Tamaño real de la imagen (lo mide el editor) para cortarla en trozos con enlace.
    natW: z.number().int().min(0).max(20000).default(0), natH: z.number().int().min(0).max(20000).default(0),
    zones: z.array(zoneSchema).max(8).default([]), overlay: overlaySchema.nullable().default(null) }),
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
      return { id, type, url: "", alt: "", link: "", cta: "", width: 100, align: "center", natW: 0, natH: 0, zones: [], overlay: null };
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
  /** Valores de las variables de quien recibe (ver `emailVariables.ts`). */
  vars?: Record<string, string>;
  /** En el editor: en vez de valores, muestra cada variable como etiqueta con este nombre. */
  varChips?: Record<string, string> | null;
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

/** Valor de una variable: las de la persona salen de su nombre; el resto, de `ctx.vars` (vacío si no hay). */
function varValue(key: string, ctx: { name?: string; clinicName: string; vars?: Record<string, string> }) {
  const full = (ctx.name ?? "").trim().replace(/\s+/g, " ");
  const v = ctx.vars?.[key];
  if (v !== undefined) return v;
  if (key === "nombre_completo") return full;
  if (key === "nombre") return full.split(" ")[0] || "";
  if (key === "apellido") return full.split(" ").slice(1).join(" ");
  if (key === "clinica") return ctx.clinicName;
  return "";
}

/** Reemplaza las variables con los datos de quien recibe (o los de ejemplo en la vista previa). */
export function fillVars(s: string, ctx: { name?: string; clinicName: string; vars?: Record<string, string> }) {
  return s.replace(VAR_TOKEN, (_m, key: string) => varValue(key.toLowerCase(), ctx));
}
const vars = fillVars;

const CHIP = "display:inline-block;background:#dcf3f6;color:#0b6b75;border-radius:999px;padding:0 8px;font-weight:600;font-size:0.9em;line-height:1.5;white-space:nowrap";
/** Texto escapado con sus variables: valores al enviar, o etiquetas con fondo en el editor. */
function varHtml(raw: string, ctx: RenderContext) {
  if (!ctx.varChips) return esc(vars(raw, ctx));
  const labels = ctx.varChips;
  return raw
    .split(VAR_SPLIT)
    .map((part, i) => (i % 2 ? `<span style="${CHIP}">${esc(labels[keyOf(part)] ?? fallbackLabel(keyOf(part)))}</span>` : esc(part)))
    .join("");
}

function inline(raw: string, ctx: RenderContext, st: EmailStyles) {
  let h = varHtml(raw, ctx);
  h = h.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => {
    const u = safeUrl(href.replace(/&amp;/g, "&"));
    return u ? `<a href="${esc(ctx.track ? ctx.track(u) : u)}" style="color:${st.linkColor};text-decoration:underline">${label}</a>` : label;
  });
  h = h.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  return h.replace(/\n/g, "<br/>");
}

function button(label: string, url: string | null, al: string, ctx: RenderContext, st: EmailStyles) {
  const href = url ? esc(ctx.track ? ctx.track(url) : url) : "#";
  return `<div style="text-align:${al};padding:8px 0"><a href="${href}" style="display:inline-block;background:${st.buttonBg};color:${st.buttonText};text-decoration:none;font-weight:700;font-size:${st.fontSize}px;padding:13px 26px;border-radius:${st.buttonRadius}px">${varHtml(label, ctx) || "Botón"}</a></div>`;
}

// ─── Imagen con zonas y botón encima ────────────────────────────────────────
const CLD = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;
const TRANSFORM = /^[a-z]{1,4}_[^/]*$/i;

/** Si la imagen está en Cloudinary, la dirección de un recorte (en píxeles de la imagen). */
export function cloudinaryCrop(url: string, x: number, y: number, w: number, h: number, out?: { w: number; h: number }): string | null {
  const m = url.match(CLD);
  if (!m) return null;
  const segs = m[2].split("/");
  let i = 0;
  while (i < segs.length - 1 && TRANSFORM.test(segs[i])) i++;
  const parts = [`c_crop,x_${Math.round(x)},y_${Math.round(y)},w_${Math.max(1, Math.round(w))},h_${Math.max(1, Math.round(h))}`];
  // Tamaño exacto de entrega (el doble del que se muestra, para pantallas retina): los trozos calzan sin rayas.
  if (out) parts.push(`c_scale,w_${Math.max(1, Math.round(out.w))},h_${Math.max(1, Math.round(out.h))}`);
  segs.splice(i, 0, ...parts, "q_auto");
  return m[1] + segs.join("/");
}

export const isCloudinaryUrl = (url: string) => CLD.test(url.trim());

/** La imagen se puede cortar en trozos con enlace: está en Cloudinary, sabemos su tamaño y tiene zonas o botón. */
export function canSlice(b: Extract<EmailBlock, { type: "image" }>) {
  const hasWork = b.zones.some((z) => safeUrl(z.url)) || Boolean(b.overlay && b.overlay.label.trim() && safeUrl(b.overlay.url));
  return hasWork && b.natW > 0 && b.natH > 0 && isCloudinaryUrl(b.url);
}

/** Alto del botón encima de la imagen en el correo (px). */
export const OVERLAY_BAND_PX = 64;

/**
 * Corta la imagen en franjas y celdas (recortes de Cloudinary): cada zona es una celda con su enlace
 * y el botón va en una franja con ese trozo de imagen de fondo. Los cortes se calculan en píxeles del
 * correo (enteros) y cada trozo se pide a ese tamaño exacto, así no quedan rayas entre trozos.
 * Funciona en Gmail, Outlook y Apple Mail (en Outlook de escritorio la franja del botón muestra el
 * color de fondo en vez de la imagen).
 */
function renderSlicedImage(b: Extract<EmailBlock, { type: "image" }>, src: string, ctx: RenderContext, st: EmailStyles): string {
  const W = b.natW;
  const H = b.natH;
  const OW = Math.round(((st.width - 64) * b.width) / 100); // ancho en el correo
  const scale = OW / W;
  const OH = Math.max(1, Math.round(H * scale));
  const ox = (p: number) => Math.max(0, Math.min(OW, Math.round((p / 100) * OW)));
  const oy = (p: number) => Math.max(0, Math.min(OH, Math.round((p / 100) * OH)));
  const sx = (v: number) => Math.min(W, Math.round(v / scale));
  const sy = (v: number) => Math.min(H, Math.round(v / scale));
  const fallback = safeUrl(b.link);
  const href = (u: string) => esc(ctx.track ? ctx.track(u) : u);
  const ov = b.overlay && b.overlay.label.trim() && safeUrl(b.overlay.url) ? b.overlay : null;
  let band: { y0: number; y1: number } | null = null;
  if (ov) {
    const bh = Math.min(OH, OVERLAY_BAND_PX);
    const y0 = Math.max(0, Math.min(OH - bh, oy(ov.y) - Math.round(bh / 2)));
    band = { y0, y1: y0 + bh };
  }
  const zones = b.zones
    .map((z) => ({ x0: ox(z.x), y0: oy(z.y), x1: ox(z.x + z.w), y1: oy(z.y + z.h), url: safeUrl(z.url), alt: z.label }))
    .filter((z): z is typeof z & { url: string } => Boolean(z.url) && z.x1 > z.x0 && z.y1 > z.y0);
  const ys = Array.from(new Set([0, OH, ...zones.flatMap((z) => [z.y0, z.y1]), ...(band ? [band.y0, band.y1] : [])])).sort((a, c) => a - c);

  type Row = { y0: number; y1: number; kind: "plain" | "cells" | "button"; cover: typeof zones };
  const rows: Row[] = [];
  for (let i = 0; i < ys.length - 1; i++) {
    const [y0, y1] = [ys[i], ys[i + 1]];
    if (y1 <= y0) continue;
    if (band && y0 >= band.y0 && y1 <= band.y1) {
      rows.push({ y0, y1, kind: "button", cover: [] });
      continue;
    }
    const cover = zones.filter((z) => z.y0 <= y0 && z.y1 >= y1);
    const last = rows[rows.length - 1];
    if (!cover.length && last?.kind === "plain") last.y1 = y1;
    else rows.push({ y0, y1, kind: cover.length ? "cells" : "plain", cover });
  }

  // Un trozo en coordenadas del correo: se recorta del original y se entrega al doble de tamaño.
  const piece = (x0: number, y0: number, x1: number, y1: number) => cloudinaryCrop(src, sx(x0), sy(y0), sx(x1) - sx(x0), sy(y1) - sy(y0), { w: (x1 - x0) * 2, h: (y1 - y0) * 2 }) ?? src;
  const img = (x0: number, y0: number, x1: number, y1: number, alt: string) =>
    `<img src="${esc(piece(x0, y0, x1, y1))}" width="${x1 - x0}" height="${y1 - y0}" alt="${esc(alt)}" style="display:block;width:100%;max-width:${x1 - x0}px;height:auto;border:0;outline:none"/>`;
  const wrap = (inner: string, url: string | null) => (url ? `<a href="${href(url)}" target="_blank" style="display:block;line-height:0">${inner}</a>` : inner);
  const cellTd = `padding:0;line-height:0;font-size:0`;
  const rowHtml = (r: Row) => {
    const h = r.y1 - r.y0;
    if (r.kind === "button" && ov) {
      const bg = piece(0, r.y0, OW, r.y1);
      const a = `<a href="${href(safeUrl(ov.url) as string)}" target="_blank" style="display:inline-block;background:${st.buttonBg};color:${st.buttonText};text-decoration:none;font-family:${st.font},Arial,sans-serif;font-weight:700;font-size:${st.fontSize}px;line-height:1.2;padding:13px 26px;border-radius:${st.buttonRadius}px">${varHtml(ov.label, ctx)}</a>`;
      return `<td background="${esc(bg)}" bgcolor="${st.bodyBg}" height="${h}" valign="middle" style="background-image:url(${esc(bg)});background-size:cover;background-position:center;height:${h}px;padding:0 16px;text-align:${ov.align}">${a}</td>`;
    }
    if (r.kind === "plain") return `<td style="${cellTd}">${wrap(img(0, r.y0, OW, r.y1, b.alt), fallback)}</td>`;
    const xs = Array.from(new Set([0, OW, ...r.cover.flatMap((z) => [z.x0, z.x1])])).sort((a, c) => a - c);
    const cells: string[] = [];
    for (let j = 0; j < xs.length - 1; j++) {
      const [x0, x1] = [xs[j], xs[j + 1]];
      if (x1 <= x0) continue;
      const z = r.cover.find((c) => c.x0 <= x0 && c.x1 >= x1);
      cells.push(`<td width="${x1 - x0}" valign="top" style="${cellTd};width:${(((x1 - x0) / OW) * 100).toFixed(4)}%">${wrap(img(x0, r.y0, x1, r.y1, z?.alt || b.alt), z?.url ?? fallback)}</td>`);
    }
    return cells.join("");
  };
  const margin = b.align === "center" ? "0 auto" : b.align === "right" ? "0 0 0 auto" : "0";
  const inner = rows
    .map((r) => `<tr><td style="${cellTd}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;table-layout:fixed"><tr>${rowHtml(r)}</tr></table></td></tr>`)
    .join("");
  return `<table role="presentation" width="${OW}" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;max-width:${OW}px;margin:${margin}">${inner}</table>`;
}

/** HTML de un bloque (sin el marco del correo). */
export function renderBlock(b: EmailBlock, ctx: RenderContext, st: EmailStyles): string {
  const p = (al: string) => `font-family:${st.font},Arial,sans-serif;font-size:${st.fontSize}px;line-height:1.6;color:${st.textColor};text-align:${al};margin:0`;
  switch (b.type) {
    case "heading":
      return `<h${b.level} style="font-family:${st.font},Arial,sans-serif;color:${st.headingColor};font-size:${b.level === 1 ? 26 : 20}px;line-height:1.25;margin:4px 0;text-align:${b.align}">${varHtml(b.text, ctx) || "&nbsp;"}</h${b.level}>`;
    case "text":
      return `<p style="${p(b.align)}">${inline(b.text, ctx, st) || "&nbsp;"}</p>`;
    case "button":
      return button(b.label, safeUrl(b.url), b.align, ctx, st);
    case "image": {
      const src = safeUrl(b.url);
      if (src && canSlice(b)) {
        const link = safeUrl(b.link);
        const sliced = renderSlicedImage(b, src, ctx, st);
        return link && b.cta.trim() ? sliced + button(b.cta, link, b.align, ctx, st) : sliced;
      }
      if (!src) return `<div style="border:1px dashed #cbd5e1;border-radius:12px;padding:28px;text-align:center;color:#94a3b8;font-family:Arial,sans-serif;font-size:13px">Imagen: pega la dirección de la imagen</div>`;
      const img = `<img src="${esc(src)}" alt="${esc(b.alt)}" style="max-width:100%;width:${b.width}%;height:auto;border:0;border-radius:12px;display:inline-block"/>`;
      // Sin cortes (imagen externa): la imagen entera lleva al enlace o a la primera zona; el botón va debajo.
      const link = safeUrl(b.link) ?? b.zones.map((z) => safeUrl(z.url)).find(Boolean) ?? null;
      const ov = b.overlay && b.overlay.label.trim() ? safeUrl(b.overlay.url) : null;
      const pic = `<div style="text-align:${b.align}">${link ? `<a href="${esc(ctx.track ? ctx.track(link) : link)}">${img}</a>` : img}</div>`;
      // Botón de llamada a la acción bajo la imagen (p. ej. «Agendar hora»), al mismo enlace.
      const under = link && b.cta.trim() ? button(b.cta, link, b.align, ctx, st) : "";
      return pic + (ov && b.overlay ? button(b.overlay.label, ov, b.overlay.align, ctx, st) : "") + under;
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
    else if (b.type === "image") {
      if (b.overlay && b.overlay.label.trim() && safeUrl(b.overlay.url)) out.push(`${vars(b.overlay.label, ctx)}: ${safeUrl(b.overlay.url)}`);
      for (const z of b.zones) if (z.label.trim() && safeUrl(z.url)) out.push(`${z.label}: ${safeUrl(z.url)}`);
      if (b.cta.trim() && safeUrl(b.link)) out.push(`${vars(b.cta, ctx)}: ${safeUrl(b.link)}`);
    }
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
    if (b.type === "image") {
      add(safeUrl(b.link));
      b.zones.forEach((z) => add(safeUrl(z.url)));
      if (b.overlay) add(safeUrl(b.overlay.url));
    }
    if (b.type === "social") [b.instagram, b.facebook, b.tiktok, b.web].forEach((u) => add(safeUrl(u)));
    if (b.type === "social" && b.whatsapp.replace(/\D/g, "").length >= 8) set.add(`https://wa.me/${b.whatsapp.replace(/\D/g, "")}`);
    if (b.type === "review" && reviewUrl) add(safeUrl(reviewUrl));
    const texts = b.type === "text" || b.type === "heading" ? [b.text] : b.type === "columns" ? [b.left, b.right] : [];
    for (const s of texts) for (const m of Array.from(s.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g))) add(safeUrl(m[1]));
  }
  return set;
}
