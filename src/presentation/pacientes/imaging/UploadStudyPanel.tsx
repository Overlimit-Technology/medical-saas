"use client";

import { useEffect, useRef, useState } from "react";
import { FileImage, ShieldCheck, Upload } from "lucide-react";
import { LinkIfAllowed } from "@/presentation/shell/LinkIfAllowed";
import { Button, Field, Input, Select, SidePanel, Textarea } from "@/presentation/ui";
import type { TreatmentPlanItem } from "../types";

type Kind = "PHOTO" | "XRAY" | "EXAM_PDF";
const KIND_OPTIONS: Array<{ value: Kind; label: string }> = [
  { value: "XRAY", label: "Radiografía o imagen" },
  { value: "PHOTO", label: "Foto clínica" },
  { value: "EXAM_PDF", label: "Examen en PDF" },
];
const ACCEPT: Record<Kind, string> = {
  PHOTO: "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp",
  XRAY: "image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf",
  EXAM_PDF: "application/pdf,.pdf",
};

/**
 * PA14 · Subir un estudio a la ficha: tipo (foto clínica, radiografía o examen en PDF), zona y tratamiento de la foto,
 * y el consentimiento de fotos ahí mismo si falta. La foto se guarda sin metadatos (ubicación, cámara).
 */
export default function UploadStudyPanel({
  open,
  patientId,
  patientName,
  uploaderName,
  plans,
  zones,
  onClose,
  onSaved,
}: {
  open: boolean;
  patientId: string;
  patientName: string;
  uploaderName: string;
  plans: TreatmentPlanItem[];
  zones: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<Kind>("XRAY");
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [zone, setZone] = useState("");
  const [planId, setPlanId] = useState("");
  const [status, setStatus] = useState("pendiente");
  const [observation, setObservation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [saving, setSaving] = useState(false);
  // Consentimiento de fotos: null = no se sabe todavía.
  const [photoConsent, setPhotoConsent] = useState<boolean | null>(null);
  const [consentText, setConsentText] = useState("");
  const [signer, setSigner] = useState("");
  const [relation, setRelation] = useState("");
  const [consentBusy, setConsentBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setKind("XRAY");
    setFile(null);
    setName("");
    setZone("");
    setPlanId("");
    setStatus("pendiente");
    setObservation("");
    setError(null);
    setFull(false);
    setSigner(patientName);
    setRelation("");
    setPhotoConsent(null);
    fetch(`/api/patients/${patientId}/consents`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!j?.ok) return;
        setPhotoConsent((j.items as Array<{ scope: string }>).some((c) => c.scope === "PHOTOS"));
        setConsentText(j.photosText ?? "");
      })
      .catch(() => undefined);
  }, [open, patientId, patientName]);

  const needsConsent = kind === "PHOTO" && photoConsent === false;

  const recordConsent = async () => {
    if (signer.trim().length < 2) return setError("Escribe el nombre de quien da el consentimiento.");
    setConsentBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/patients/${patientId}/consents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: "PHOTOS", signerName: signer.trim(), relation: relation.trim() || null }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo registrar el consentimiento.");
      setPhotoConsent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo registrar el consentimiento.");
    } finally {
      setConsentBusy(false);
    }
  };

  const submit = async () => {
    if (needsConsent) return setError("Primero registra el consentimiento para fotos clínicas.");
    if (!file) return setError(kind === "PHOTO" ? "Elige la foto." : "Elige la imagen o el PDF del estudio.");
    if (file.size > 25 * 1024 * 1024) return setError("El archivo pesa más de 25 MB. Reduce su tamaño e inténtalo de nuevo.");
    if (!name.trim()) return setError(kind === "PHOTO" ? "Escribe un nombre, por ejemplo «Control 2 meses»." : "Escribe el nombre del estudio, por ejemplo «Radiografía panorámica».");
    if (kind === "PHOTO" && !zone.trim()) return setError("Indica la zona de la foto (por ejemplo «Rostro frontal»): sirve para comparar antes y después.");
    setSaving(true);
    setError(null);
    setFull(false);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("patientId", patientId);
      fd.append("kind", kind);
      const up = await fetch("/api/imaging/upload", { method: "POST", body: fd });
      const upJson = await up.json().catch(() => null);
      if (upJson?.code === "STORAGE_FULL") setFull(true);
      if (upJson?.code === "PHOTO_CONSENT_REQUIRED") setPhotoConsent(false);
      if (!up.ok || !upJson?.ok || !upJson.file) throw new Error(upJson?.error ?? (up.status === 413 ? "El archivo pesa más de 25 MB." : "No se pudo subir el archivo."));
      const res = await fetch(`/api/patients/${patientId}/imaging`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studyName: name.trim(),
          doctorName: uploaderName,
          status,
          file: upJson.file,
          observation: observation.trim() || null,
          kind: kind === "XRAY" && upJson.file.mimeType === "application/pdf" ? "EXAM_PDF" : kind,
          zone: kind === "PHOTO" ? zone.trim() : null,
          treatmentPlanId: planId || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar el estudio.");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el estudio.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title={kind === "PHOTO" ? "Subir foto clínica" : "Subir estudio"}
      description="Queda en la ficha del paciente. La imagen y la observación solo las ve el equipo clínico."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button icon={Upload} loading={saving} disabled={needsConsent} onClick={() => void submit()}>
            {kind === "PHOTO" ? "Guardar foto" : "Guardar estudio"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Tipo">
          <Select value={kind} onChange={(v) => { setKind(v as Kind); setFile(null); }} ariaLabel="Tipo de estudio" options={KIND_OPTIONS} />
        </Field>

        {needsConsent ? (
          <div className="rounded-xl border border-line bg-surface-2 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink">
              <ShieldCheck className="h-4 w-4 text-accent-strong" aria-hidden /> Falta el consentimiento para fotos clínicas
            </p>
            <p className="mt-2 text-sm text-ink-2">{consentText}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Lo da">
                <Input value={signer} onChange={(e) => setSigner(e.target.value)} maxLength={120} />
              </Field>
              <Field label="Relación con el paciente" optional hint="Si es un menor o lo da un representante.">
                <Input value={relation} onChange={(e) => setRelation(e.target.value)} maxLength={60} placeholder="Madre, tutor…" />
              </Field>
            </div>
            <Button className="mt-3" size="sm" icon={ShieldCheck} loading={consentBusy} onClick={() => void recordConsent()}>
              Registrar consentimiento
            </Button>
            <p className="mt-2 text-xs text-ink-3">La firma en pantalla o a distancia llegará con los consentimientos digitales.</p>
          </div>
        ) : null}

        <Field
          label="Archivo"
          required
          hint={kind === "PHOTO" ? "JPG, PNG o WebP, hasta 25 MB. Se guarda sin la ubicación ni los datos del teléfono." : "JPG, PNG, WebP o PDF, hasta 25 MB. Las fotos HEIC del iPhone aún no se admiten."}
        >
          <div>
            <input ref={fileRef} type="file" accept={ACCEPT[kind]} className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <Button variant="secondary" icon={FileImage} onClick={() => fileRef.current?.click()} disabled={needsConsent}>
              {file ? file.name : "Elegir archivo"}
            </Button>
          </div>
        </Field>
        <Field label={kind === "PHOTO" ? "Nombre" : "Nombre del estudio"} required>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "PHOTO" ? "Antes del tratamiento" : "Radiografía panorámica"} />
        </Field>
        {kind === "PHOTO" ? (
          <Field label="Zona" required hint="Usa el mismo nombre en cada control para poder comparar antes y después.">
            <div>
              <Input value={zone} onChange={(e) => setZone(e.target.value)} list="imaging-zones" maxLength={60} placeholder="Rostro frontal" />
              <datalist id="imaging-zones">
                {zones.map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </div>
          </Field>
        ) : null}
        {plans.length ? (
          <Field label="Tratamiento" optional>
            <Select
              value={planId}
              onChange={setPlanId}
              ariaLabel="Tratamiento del estudio"
              options={[{ value: "", label: "Sin tratamiento" }, ...plans.map((p) => ({ value: p.id, label: p.name }))]}
            />
          </Field>
        ) : null}
        <Field label="Estado">
          <Select value={status} onChange={setStatus} ariaLabel="Estado del estudio" options={[{ value: "pendiente", label: "Pendiente de revisar" }, { value: "completado", label: "Revisado" }]} />
        </Field>
        <Field label="Observación" optional>
          <Textarea rows={3} value={observation} onChange={(e) => setObservation(e.target.value)} />
        </Field>
        {error ? (
          <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            {error}
            {full ? (
              <>
                {" "}
                <LinkIfAllowed href="/configuracion/plan" className="font-semibold underline" otherwise="Avísale a administración.">Ver el plan</LinkIfAllowed>
              </>
            ) : null}
          </p>
        ) : null}
      </div>
    </SidePanel>
  );
}
