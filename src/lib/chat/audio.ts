/** Audios del chat del equipo: hasta 3 minutos, se escuchan antes de enviar. Sin transcripción. */
export const AUDIO_MAX_SECONDS = 180;
/** Tope del servidor: 3 minutos de voz pesan menos de 1 MB; con esto alcanza para cualquier navegador. */
export const AUDIO_MAX_BYTES = 8 * 1024 * 1024;
export const AUDIO_SPEEDS = [1, 1.5, 2] as const;

export const isAudioType = (type?: string | null) => Boolean(type?.startsWith("audio/"));
export const isAudioTooBig = (a?: { fileType: string; fileSize: number }) => Boolean(a && isAudioType(a.fileType) && a.fileSize > AUDIO_MAX_BYTES);

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const speedLabel = (s: number) => `${String(s).replace(".", ",")}x`;

/** La duración viaja en el nombre («Audio 0-42.webm»): lo que graba el navegador no la trae adentro. */
export const audioFileName = (seconds: number, type: string) => `Audio ${clock(seconds).replace(":", "-")}.${type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"}`;
export function audioSeconds(name?: string | null): number | null {
  const m = /^Audio (\d+)-(\d\d)\./.exec(name ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Lo que se lee en la lista de conversaciones. */
export function attachmentLine(type?: string | null, name?: string | null) {
  if (!isAudioType(type)) return `[Archivo] ${name || "Adjunto"}`;
  const s = audioSeconds(name);
  return s === null ? "Audio" : `Audio de ${clock(s)}`;
}

/** Cloudinary lo convierte a mp3 con solo cambiar la terminación: así un audio de Chrome suena también en iPhone. */
export const mp3Url = (url: string) => (/^https:\/\/res\.cloudinary\.com\//.test(url) ? url.replace(/\.(webm|ogg|m4a|mp4)$/i, ".mp3") : url);
