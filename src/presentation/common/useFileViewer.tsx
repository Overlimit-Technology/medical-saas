"use client";

import { useCallback, useState } from "react";
import ImageViewerOverlay from "./ImageViewerOverlay";

type Viewing = { url: string; mime: string | null; title: string; downloadName: string | null };

/** ¿Se puede mostrar dentro de la app? Imágenes, PDF y páginas HTML; lo demás (Word, video, audio…) se descarga. */
export function viewableInApp(mime: string | null | undefined): boolean {
  if (!mime) return false;
  return mime.startsWith("image/") || mime === "application/pdf" || mime === "text/html";
}

const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/heic": "heic" };

/** Nombre para guardar el archivo: si no trae extensión, se agrega la de su tipo («Boleta» → «Boleta.pdf»). */
export function downloadNameFor(name: string | null | undefined, mime: string | null | undefined): string | null {
  const base = name?.trim();
  if (!base) return null;
  if (/\.[a-z0-9]{2,5}$/i.test(base)) return base;
  const ext = mime ? EXT[mime] : undefined;
  return ext ? `${base}.${ext}` : base;
}

/** Descarga en la misma pestaña (el navegador guarda el archivo y la pantalla no cambia). */
export function downloadFile(url: string, name?: string | null) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name || "";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * F-109 (§3.1 «nada de pestañas nuevas») · Abre un archivo en el visor a pantalla completa de la app (Esc cierra y
 * devuelve el foco). Si el formato no se puede mostrar, lo descarga sin salir de la pantalla.
 *
 * `const files = useFileViewer(); files.open(url, mime, "Boleta"); … {files.viewer}`
 */
export function useFileViewer(label = "Archivo") {
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const open = useCallback((url: string, mime?: string | null, title?: string | null, downloadName?: string | null) => {
    const name = title?.trim() || "Archivo";
    if (!viewableInApp(mime)) {
      downloadFile(url, downloadNameFor(downloadName ?? title, mime));
      return;
    }
    setViewing({ url, mime: mime ?? null, title: name, downloadName: downloadNameFor(downloadName ?? title, mime) });
  }, []);
  const close = useCallback(() => setViewing(null), []);
  const viewer = (
    <ImageViewerOverlay
      open={Boolean(viewing)}
      src={viewing?.url ?? null}
      title={viewing?.title ?? ""}
      mimeType={viewing?.mime}
      onClose={close}
      label={label}
      downloadName={viewing?.mime === "text/html" ? null : viewing?.downloadName ?? viewing?.title ?? null}
    />
  );
  return { open, close, viewer };
}
