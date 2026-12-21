"use client";

import { useCallback, useState } from "react";
import ImageViewerOverlay from "./ImageViewerOverlay";

type Viewing = { url: string; mime: string | null; title: string; downloadName: string | null };

/** ¿Se puede mostrar dentro de la app? Imágenes, PDF y páginas HTML; lo demás (Word, video, audio…) se descarga. */
export function viewableInApp(mime: string | null | undefined): boolean {
  if (!mime) return false;
  return mime.startsWith("image/") || mime === "application/pdf" || mime === "text/html";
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
      downloadFile(url, downloadName ?? title);
      return;
    }
    setViewing({ url, mime: mime ?? null, title: name, downloadName: downloadName ?? title ?? null });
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
