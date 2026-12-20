"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Eye, Loader2 } from "lucide-react";
import type { ViewerStudy } from "@/presentation/pacientes/imaging/dicom/DicomViewer";

const DicomViewer = dynamic(() => import("@/presentation/pacientes/imaging/dicom/DicomViewer"), { ssr: false });

/**
 * PA18 · «Ver» un estudio de imágenes que la clínica compartió con el paciente: visor de solo lectura (cortes, zoom,
 * mover y ventana/nivel). Las imágenes llegan por la ruta del portal, que verifica que el estudio siga compartido.
 */
export default function PortalImagingButton({ slug, studyId }: { slug: string; studyId: string }) {
  const [study, setStudy] = useState<ViewerStudy | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/imagenes/${studyId}`, { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(body?.error ?? "No se pudo abrir el estudio.");
      setStudy({ ...body.study, patientName: "" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo abrir el estudio.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="btn quiet sm" onClick={() => void open()} disabled={busy}>
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Eye size={15} />}
        Ver
      </button>
      {error ? <span className="small" role="alert">{error}</span> : null}
      {study ? <DicomViewer study={study} mode="portal" portalSlug={slug} onClose={() => setStudy(null)} /> : null}
    </>
  );
}
