// Color de marca de cada clínica -> tonos del sistema de diseño (--rd-accent, -strong, -soft).
// Los tokens van como "R G B" porque Tailwind los usa con opacidad: rgb(var(--rd-accent) / 0.35).

export const DEFAULT_BRAND_COLOR = "#50c9d5";

/** Colores sugeridos para elegir rápido (todos con buen contraste en texto oscuro o blanco). */
export const BRAND_PRESETS: { name: string; hex: string }[] = [
  { name: "Turquesa Zensya", hex: "#50c9d5" },
  { name: "Azul clínico", hex: "#3b82f6" },
  { name: "Índigo", hex: "#6366f1" },
  { name: "Verde salud", hex: "#22c55e" },
  { name: "Esmeralda", hex: "#10b981" },
  { name: "Coral", hex: "#f97362" },
  { name: "Rosa", hex: "#ec4899" },
  { name: "Ámbar", hex: "#f59e0b" },
  { name: "Lavanda", hex: "#a78bfa" },
  { name: "Grafito", hex: "#475569" },
];

type Rgb = [number, number, number];

export function isHexColor(value: string | null | undefined): value is string {
  return !!value && /^#[0-9a-fA-F]{6}$/.test(value);
}

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as Rgb;
}

function luminance([r, g, b]: Rgb) {
  const c = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrastRatio(a: Rgb, b: Rgb) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

const WHITE: Rgb = [255, 255, 255];
const INK: Rgb = [8, 11, 4];

/** Tono para texto y enlaces: se oscurece hasta llegar a 4.5:1 sobre blanco (AA). */
function strongTone(base: Rgb): Rgb {
  let t = 0;
  let c = base;
  while (contrastRatio(c, WHITE) < 4.5 && t < 0.9) {
    t += 0.05;
    c = mix(base, [0, 0, 0], t);
  }
  return c;
}

const toToken = ([r, g, b]: Rgb) => `${r} ${g} ${b}`;

/** Tokens CSS de la marca en modo claro. */
export function brandTokens(hex: string) {
  const base = hexToRgb(hex);
  const onAccent = contrastRatio(base, INK) >= contrastRatio(base, WHITE) ? INK : WHITE;
  return {
    "--rd-accent": toToken(base),
    "--rd-accent-strong": toToken(strongTone(base)),
    "--rd-accent-soft": toToken(mix(base, WHITE, 0.86)),
    "--rd-on-accent": toToken(onAccent),
  } as const;
}

/** Igual que brandTokens pero en hex, para vistas previas que no usan las variables CSS. */
export function brandSwatches(hex: string) {
  const base = hexToRgb(hex);
  const toHex = (c: Rgb) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  const onAccent = contrastRatio(base, INK) >= contrastRatio(base, WHITE) ? INK : WHITE;
  return { accent: hex, strong: toHex(strongTone(base)), soft: toHex(mix(base, WHITE, 0.86)), onAccent: toHex(onAccent) };
}
