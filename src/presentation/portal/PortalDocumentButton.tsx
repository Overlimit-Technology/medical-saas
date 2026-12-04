"use client";

import { useState } from "react";
import { Eye } from "lucide-react";
import ImageViewerOverlay from "@/presentation/common/ImageViewerOverlay";

/** PA14 · «Ver» un documento del portal sin salir de la página ni abrir otra pestaña. */
export default function PortalDocumentButton({ src, title, isPdf }: { src: string; title: string; isPdf?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn quiet sm" onClick={() => setOpen(true)}>
        <Eye size={15} />
        Ver
      </button>
      <ImageViewerOverlay open={open} src={src} title={title} mimeType={isPdf ? "application/pdf" : null} onClose={() => setOpen(false)} />
    </>
  );
}
