/**
 * PA08 · Citas por videollamada con el enlace del propio profesional (Meet, Zoom, Teams u otro). Zensya no transmite ni
 * graba nada: guarda el enlace y se lo muestra a quien corresponde.
 */
export const VIDEO_LINK_HELP = "Pega el enlace completo de Google Meet, Zoom, Teams u otro. Por ejemplo: https://meet.google.com/abc-defg-hij";

/** El enlace listo para guardar, o null si no es una dirección segura de internet. */
export function readVideoLink(text: string | null | undefined): string | null {
  const raw = (text ?? "").trim();
  if (!raw || raw.length > 600 || /[\s<>"'`\\]/.test(raw)) return null;
  // La gente suele copiar «meet.google.com/abc» sin el https.
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  // Un sitio con nombre: ni direcciones numéricas ni equipos de la red interna.
  if (!/^(?:[a-z\d-]+\.)+[a-z][a-z\d-]+$/i.test(url.hostname) || /\.(?:local|localhost|internal|test)$/i.test(url.hostname)) return null;
  return url.toString();
}

const APPS: [RegExp, string][] = [
  [/(^|\.)meet\.google\.com$/i, "Google Meet"],
  [/(^|\.)zoom\.us$/i, "Zoom"],
  [/(^|\.)teams\.(?:microsoft|live)\.com$/i, "Teams"],
  [/(^|\.)whereby\.com$/i, "Whereby"],
  [/(^|\.)doxy\.me$/i, "Doxy"],
];

/** «Google Meet», «Zoom»… o el nombre del sitio. */
export function videoAppName(link: string): string {
  try {
    const host = new URL(link).hostname;
    return APPS.find(([re]) => re.test(host))?.[1] ?? host.replace(/^www\./, "");
  } catch {
    return "Videollamada";
  }
}

/** El paciente ve el botón mientras la cita siga en pie, también si ya partió. */
export function videoLinkForPatient(a: { videoLink: string | null; status: string; endAt: Date }, now = new Date()): string | null {
  if (!a.videoLink || (a.status !== "SCHEDULED" && a.status !== "CONFIRMED")) return null;
  // Media hora de margen: hay consultas que se alargan.
  return a.endAt.getTime() + 30 * 60_000 > now.getTime() ? a.videoLink : null;
}
