"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, FilePlus2, FileText, Globe, Lock, Mail, ScanSearch } from "lucide-react";
import { Badge, Button, Field, Select, SidePanel, useToast } from "@/presentation/ui";
import ImageViewerOverlay from "@/presentation/common/ImageViewerOverlay";
import { announceLock } from "@/data/consultations/ConsultationsRepository";

type Template = { id: string; name: string; templateType: string; typeLabel: string; clinical: boolean; version: number };
type Doc = {
  id: string;
  title: string;
  typeLabel: string;
  status: "DRAFT" | "ISSUED" | "SIGNED" | "SENT" | string;
  clinical: boolean;
  category?: string | null;
  issuedAt: string;
  sentVia: string[];
  portalVisible: boolean;
  missingFields: string[];
  author: string;
  templateVersion: number | null;
  /** Informe de salud mental que esta persona no puede abrir: trae la explicación. */
  reserved?: string | null;
  url: string;
};

const STATUS: Record<string, { label: string; tone: "neutral" | "success" | "accent" | "warning" }> = {
  DRAFT: { label: "Borrador", tone: "neutral" },
  ISSUED: { label: "Emitido", tone: "accent" },
  SIGNED: { label: "Firmado", tone: "success" },
  SENT: { label: "Enviado", tone: "success" },
  VOIDED: { label: "Anulado", tone: "warning" },
};

const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium", timeStyle: "short", hourCycle: "h23" }).format(new Date(iso));

async function readError(res: Response, fallback: string) {
  const json = await res.json().catch(() => null);
  announceLock(res.status, json?.code);
  return (json?.error as string | undefined) ?? fallback;
}

/**
 * PA07 · Documentos emitidos del paciente y «Nuevo documento»: elegir la plantilla, ver la vista previa, emitir el PDF
 * (queda privado en Documentos) y compartirlo por correo o en el portal. Todo dentro de la app.
 */
export default function PatientDocuments({
  patientId,
  appointments,
  plans,
}: {
  patientId: string;
  appointments: { id: string; startAt: string }[];
  plans: { id: string; name: string }[];
}) {
  const toast = useToast();
  const [items, setItems] = useState<Doc[] | null>(null);
  // GC04: filtro «Exámenes» (órdenes y resultados).
  const [onlyExams, setOnlyExams] = useState(false);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [templateId, setTemplateId] = useState("");
  const [appointmentId, setAppointmentId] = useState("");
  const [planId, setPlanId] = useState("");
  const [preview, setPreview] = useState<{ url: string; missing: string[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<{ url: string; title: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/patients/${patientId}/documents`, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) {
      setItems([]);
      setError(res ? await readError(res, "No se pudieron cargar los documentos.") : "No se pudieron cargar los documentos.");
      return;
    }
    const json = await res.json();
    setError(null);
    setItems(json.items);
    setTemplates(json.templates);
  }, [patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Libera las URL temporales de los PDF.
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview.url) : undefined), [preview]);
  useEffect(() => () => (viewing ? URL.revokeObjectURL(viewing.url) : undefined), [viewing]);

  const selected = useMemo(() => templates.find((t) => t.id === templateId) ?? null, [templates, templateId]);
  const input = () => ({ templateId, appointmentId: appointmentId || null, treatmentPlanId: planId || null });

  const start = () => {
    setTemplateId(templates[0]?.id ?? "");
    setAppointmentId("");
    setPlanId("");
    setPreview(null);
    setPanelError(null);
    setOpen(true);
  };

  const showPreview = async () => {
    if (!templateId) return setPanelError("Elige la plantilla.");
    setBusy("preview");
    setPanelError(null);
    try {
      const res = await fetch(`/api/patients/${patientId}/documents/preview`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input()) });
      if (!res.ok) throw new Error(await readError(res, "No se pudo generar la vista previa."));
      const missing = JSON.parse(decodeURIComponent(res.headers.get("X-Missing-Fields") ?? "%5B%5D")) as string[];
      const blob = await res.blob();
      setPreview({ url: URL.createObjectURL(blob), missing });
    } catch (e) {
      setPanelError(e instanceof Error ? e.message : "No se pudo generar la vista previa.");
    } finally {
      setBusy(null);
    }
  };

  const issue = async () => {
    setBusy("issue");
    setPanelError(null);
    try {
      const res = await fetch(`/api/patients/${patientId}/documents`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input()) });
      if (!res.ok) throw new Error(await readError(res, "No se pudo emitir el documento."));
      toast({ tone: "success", message: "Documento emitido y guardado en la ficha." });
      setOpen(false);
      setPreview(null);
      await load();
    } catch (e) {
      setPanelError(e instanceof Error ? e.message : "No se pudo emitir el documento.");
    } finally {
      setBusy(null);
    }
  };

  const view = async (doc: Doc) => {
    setBusy(`view-${doc.id}`);
    try {
      const res = await fetch(doc.url, { cache: "no-store" });
      if (!res.ok) throw new Error(await readError(res, "No se pudo abrir el documento."));
      setViewing({ url: URL.createObjectURL(await res.blob()), title: doc.title });
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo abrir el documento." });
    } finally {
      setBusy(null);
    }
  };

  const share = async (doc: Doc, via: "email" | "portal", remove = false) => {
    setBusy(`${via}-${doc.id}`);
    try {
      const res = await fetch(`/api/patients/${patientId}/documents/${doc.id}/share`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ via, remove }) });
      if (!res.ok) throw new Error(await readError(res, "No se pudo enviar el documento."));
      toast({ tone: "success", message: via === "email" ? "Enviado por correo al paciente." : remove ? "Quitado del portal." : "Publicado en el portal del paciente." });
      await load();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo enviar el documento." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="docs-emitidos" className="border-t border-line px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="docs-emitidos" className="flex items-center gap-2 text-sm font-semibold text-ink">
          <FileText className="h-4 w-4 text-ink-3" aria-hidden /> Documentos emitidos
        </h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {items?.some((d) => d.category?.startsWith("EXAM_")) ? (
            <div className="flex gap-1" role="group" aria-label="Filtro de documentos">
              <Button size="sm" variant={onlyExams ? "ghost" : "soft"} aria-pressed={!onlyExams} onClick={() => setOnlyExams(false)}>
                Todos
              </Button>
              <Button size="sm" variant={onlyExams ? "soft" : "ghost"} aria-pressed={onlyExams} onClick={() => setOnlyExams(true)}>
                Exámenes
              </Button>
            </div>
          ) : null}
          {templates.length ? (
            <Button size="sm" icon={FilePlus2} onClick={start}>
              Nuevo documento
            </Button>
          ) : null}
        </div>
      </div>
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
      {items === null ? (
        <p className="mt-2 text-sm text-ink-3">Cargando…</p>
      ) : items.length === 0 ? (
        <p className="mt-2 text-sm text-ink-3">
          {templates.length ? "Sin documentos todavía. Emite órdenes, recetas, presupuestos o certificados desde una plantilla." : "Para emitir documentos, crea una plantilla en Plantillas › Documentos."}
        </p>
      ) : (
        <ul className="mt-3 flex flex-col divide-y divide-line">
          {items.filter((d) => !onlyExams || d.category?.startsWith("EXAM_")).map((d) => {
            const st = STATUS[d.status] ?? STATUS.ISSUED;
            return (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{d.title}</p>
                  <p className="text-xs text-ink-3">
                    {d.typeLabel} · {when(d.issuedAt)}
                    {d.author ? ` · ${d.author}` : ""}
                    {d.portalVisible ? " · en el portal" : ""}
                    {d.missingFields.length ? ` · ${d.missingFields.length === 1 ? "faltó un dato" : `faltaron ${d.missingFields.length} datos`}` : ""}
                  </p>
                  {d.reserved ? (
                    <p className="mt-0.5 flex items-start gap-1.5 text-xs text-ink-3">
                      <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {d.reserved}
                    </p>
                  ) : null}
                </div>
                <Badge tone={st.tone}>{st.label}</Badge>
                <div className={d.reserved ? "hidden" : "flex flex-wrap gap-1"}>
                  <Button size="sm" variant="ghost" icon={Eye} loading={busy === `view-${d.id}`} onClick={() => void view(d)}>
                    Ver
                  </Button>
                  <Button size="sm" variant="ghost" icon={Mail} loading={busy === `email-${d.id}`} onClick={() => void share(d, "email")}>
                    Correo
                  </Button>
                  <Button size="sm" variant="ghost" icon={Globe} loading={busy === `portal-${d.id}`} onClick={() => void share(d, "portal", d.portalVisible)}>
                    {d.portalVisible ? "Quitar del portal" : "Portal"}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <SidePanel
        open={open}
        onClose={() => setOpen(false)}
        title="Nuevo documento"
        description="Elige la plantilla, revisa la vista previa y emite el PDF. Queda guardado en privado en la ficha."
        width={720}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" icon={ScanSearch} loading={busy === "preview"} onClick={() => void showPreview()}>
              Vista previa
            </Button>
            <Button icon={FileText} loading={busy === "issue"} disabled={!preview} onClick={() => void issue()}>
              Emitir y guardar
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Plantilla">
            <Select
              value={templateId}
              onChange={(v) => {
                setTemplateId(v);
                setPreview(null);
              }}
              ariaLabel="Plantilla del documento"
              options={templates.map((t) => ({ value: t.id, label: `${t.name} · ${t.typeLabel}` }))}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Cita" optional hint="Para los datos de fecha y hora de la cita.">
              <Select
                value={appointmentId}
                onChange={(v) => {
                  setAppointmentId(v);
                  setPreview(null);
                }}
                ariaLabel="Cita del documento"
                options={[{ value: "", label: "Ninguna" }, ...appointments.map((a) => ({ value: a.id, label: when(a.startAt) }))]}
              />
            </Field>
            <Field label="Tratamiento" optional hint="Para el nombre, el detalle y el total.">
              <Select
                value={planId}
                onChange={(v) => {
                  setPlanId(v);
                  setPreview(null);
                }}
                ariaLabel="Tratamiento del documento"
                options={[{ value: "", label: "Ninguno" }, ...plans.map((p) => ({ value: p.id, label: p.name }))]}
              />
            </Field>
          </div>
          {selected?.clinical ? <p className="text-xs text-ink-3">Documento clínico: solo lo ve el equipo clínico.</p> : null}
          {panelError ? (
            <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
              {panelError}
            </p>
          ) : null}
          {preview ? (
            <>
              {preview.missing.length ? (
                <p role="status" className="rounded-xl border border-line bg-warning-soft px-3 py-2 text-sm text-ink">
                  Faltan datos y quedarán marcados en el documento: {preview.missing.join(", ")}. Complétalos en la ficha o elige la cita o el tratamiento.
                </p>
              ) : null}
              <iframe src={preview.url} title="Vista previa del documento" className="h-[560px] w-full rounded-xl border border-line bg-white" />
            </>
          ) : (
            <p className="text-sm text-ink-3">Revisa la vista previa antes de emitir.</p>
          )}
        </div>
      </SidePanel>
      <ImageViewerOverlay open={Boolean(viewing)} src={viewing?.url ?? null} title={viewing?.title ?? "Documento"} mimeType="application/pdf" onClose={() => setViewing(null)} />
    </section>
  );
}
