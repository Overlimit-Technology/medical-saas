"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Select from "@/presentation/common/Select";
import { useToast } from "@/presentation/common/dialogs";
import { MessagingRepositoryHttp } from "@/data/messaging/MessagingRepository";
import type { WhatsAppTemplate } from "@/domain/messaging/entities";
import { CloseIcon, PlusIcon } from "../icons";
import type { CrmTheme } from "../useCrmTheme";

// Tarjeta "Plantillas de WhatsApp": lista con estado (Aprobada / En revision / Rechazada) y creacion
// con vista previa y validacion del nombre. En modo prototipo trabaja sobre plantillas de ejemplo.

type Filter = "all" | "APPROVED" | "PENDING" | "REJECTED";

const STATUS: Record<string, { label: string; cls: string }> = {
  APPROVED: { label: "Aprobada", cls: "pill st-res" },
  PENDING: { label: "Pendiente", cls: "pill st-pend" },
  REJECTED: { label: "Rechazada", cls: "pill danger" },
  PAUSED: { label: "Pausada", cls: "pill st-pend" },
  DISABLED: { label: "Deshabilitada", cls: "pill danger" },
  OTHER: { label: "Otro estado", cls: "pill neutral" },
};

const CATEGORY: Record<string, string> = { UTILITY: "Utilidad", MARKETING: "Marketing", AUTHENTICATION: "Autenticación" };
const SAMPLES = ["Josefa", "jueves 19 de noviembre", "10:00", "Dra. Valentina Soto", "Box 2"];
const NAME_RE = /^[a-z0-9_]{3,60}$/;

function variableCount(body: string) {
  const found = Array.from(body.matchAll(/\{\{(\d+)\}\}/g)).map((match) => Number(match[1]));
  return found.length ? Math.max(...found) : 0;
}

function fill(body: string, values: string[]) {
  return body.replace(/\{\{(\d+)\}\}/g, (_all, index: string) => values[Number(index) - 1] || `[variable ${index}]`);
}

const REJECT_REASONS: Record<string, string> = {
  INVALID_FORMAT: "Meta la rechazó por formato: revisa variables y ejemplos.",
  TAG_CONTENT_MISMATCH: "El contenido no coincide con la categoría elegida.",
  PROMOTIONAL: "Meta la consideró promocional: usa la categoría Marketing.",
  ABUSIVE_CONTENT: "Meta la rechazó por su contenido.",
};

export default function TemplatesCard({ canCreate, theme, demo }: { canCreate: boolean; theme: CrmTheme; demo: boolean }) {
  const repo = useMemo(() => new MessagingRepositoryHttp(), []);
  const toast = useToast();
  const [items, setItems] = useState<WhatsAppTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<"UTILITY" | "MARKETING">("UTILITY");
  const [body, setBody] = useState("");
  const [examples, setExamples] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    async (fresh = false) => {
      try {
        setItems(await repo.templates(fresh));
        setError(null);
      } catch (err) {
        setItems([]);
        setError(err instanceof Error ? err.message : "No se pudieron cargar las plantillas.");
      }
    },
    [repo]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const count = variableCount(body);
  useEffect(() => {
    setExamples((current) => Array.from({ length: count }, (_value, index) => current[index] ?? SAMPLES[index] ?? ""));
  }, [count]);

  useEffect(() => {
    if (!open) return;
    const esc = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);

  const list = items ?? [];
  const counts = (status: Filter) => list.filter((item) => status === "all" || item.status === status).length;
  const rows = list.filter((item) => filter === "all" || item.status === filter);
  const nameOk = NAME_RE.test(name);
  const nameHint = !name ? "Solo minúsculas, números y guion bajo. Ej.: recordatorio_control" : nameOk ? "Nombre válido" : "Usa solo minúsculas, números y guion bajo (mínimo 3 caracteres).";
  const canSubmit = nameOk && body.trim().length > 0 && examples.every((value) => value.trim());

  const submit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    try {
      await repo.createTemplate({ name, category, language: "es", body: body.trim(), examples: examples.map((value) => value.trim()) });
      toast({ message: demo ? "Plantilla enviada a revisión (simulada en el prototipo)." : "Plantilla enviada a revisión de Meta.", tone: "success" });
      setOpen(false);
      setName("");
      setBody("");
      setFilter("all");
      await load(true);
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : "No se pudo crear la plantilla.", tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const filters: Array<[Filter, string]> = [
    ["all", "Todas"],
    ["APPROVED", "Aprobadas"],
    ["PENDING", "Pendientes"],
    ["REJECTED", "Rechazadas"],
  ];

  return (
    <section className="card" aria-labelledby="h-tpl">
      <div className="tcard-h">
        <div>
          <h2 id="h-tpl">Plantillas de WhatsApp</h2>
          <div className="card-sub">Meta revisa cada plantilla antes de que puedas usarla. Sirven para escribir cuando la ventana de 24 h está cerrada.</div>
        </div>
        {canCreate && (
          <button type="button" className="btn btn-p btn-l" onClick={() => setOpen(true)}>
            <PlusIcon />
            Crear plantilla
          </button>
        )}
      </div>
      {error && (
        <div className="alert err" role="alert">
          <span>{error}</span>
        </div>
      )}
      <div className="seg" role="group" aria-label="Filtrar plantillas por estado" style={{ alignSelf: "flex-start" }}>
        {filters.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
            {label} <span className="mono" style={{ fontSize: 11.5 }}>{counts(id)}</span>
          </button>
        ))}
      </div>
      <div className="tpl-list" role="table" aria-label="Plantillas">
        <div className="tpl-row tpl-head" role="row">
          <span role="columnheader">Plantilla</span>
          <span className="tpl-cat" role="columnheader">Categoría</span>
          <span role="columnheader">Estado</span>
        </div>
        {items === null && (
          <div className="tpl-row" role="row">
            <span role="cell" className="muted">Cargando plantillas…</span>
          </div>
        )}
        {rows.map((item) => {
          const status = STATUS[item.status] ?? STATUS.OTHER;
          const why = item.rejectedReason ? REJECT_REASONS[item.rejectedReason] ?? item.rejectedReason : null;
          return (
            <div key={`${item.name}-${item.language}`} className="tpl-row" role="row">
              <div role="cell" style={{ minWidth: 0 }}>
                <div className="tpl-n">{item.name}</div>
                <div className="tpl-b">{item.body}</div>
                {why && <div className="tpl-why">{why}</div>}
              </div>
              <div className="tpl-cat" role="cell">
                {CATEGORY[item.category] ?? item.category}
                <span>{item.language === "es_CL" ? "Español (Chile)" : "Español"}</span>
              </div>
              <div role="cell">
                <span className={status.cls}>{status.label}</span>
              </div>
            </div>
          );
        })}
        {items !== null && rows.length === 0 && !error && (
          <div className="tpl-row" role="row">
            <span role="cell" className="muted">No hay plantillas con este filtro.</span>
          </div>
        )}
      </div>

      {open && (
        <div className="zcrm zcrm-modal-bg" data-theme={theme} onMouseDown={(event) => event.target === event.currentTarget && setOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="h-newtpl">
            <div className="modal-h">
              <div>
                <h2 id="h-newtpl">Crear plantilla de WhatsApp</h2>
                <div className="card-sub">Se envía a revisión de Meta. Suele aprobarse en minutos, a veces tarda hasta 24 horas.</div>
              </div>
              <button type="button" className="btn icon-b" aria-label="Cerrar" onClick={() => setOpen(false)}>
                <CloseIcon />
              </button>
            </div>
            <div className="modal-b">
              <div className="form">
                <label className="field">
                  <span>Nombre interno</span>
                  <input className="mono" value={name} onChange={(event) => setName(event.target.value.toLowerCase())} placeholder="recordatorio_control" aria-describedby="t-name-h" autoFocus maxLength={60} />
                  <span id="t-name-h" className={name ? (nameOk ? "ok" : "err") : ""}>{nameHint}</span>
                </label>
                <div className="field zsel">
                  <span>Categoría</span>
                  <Select
                    ariaLabel="Categoría"
                    value={category}
                    onChange={(value) => setCategory(value as "UTILITY" | "MARKETING")}
                    options={[
                      { value: "UTILITY", label: "Utilidad (citas, avisos, seguimiento)" },
                      { value: "MARKETING", label: "Marketing (campañas y promociones)" },
                    ]}
                  />
                </div>
                <label className="field">
                  <span>Mensaje</span>
                  <textarea value={body} onChange={(event) => setBody(event.target.value)} aria-describedby="t-body-h" maxLength={1024} />
                  <span id="t-body-h">Para datos que cambian, usa variables numeradas: {"{{1}}"} para el nombre, {"{{2}}"} para la fecha, y así. No empieces ni termines con una variable.</span>
                </label>
                {examples.length > 0 && (
                  <div className="row2">
                    {examples.map((value, index) => (
                      <label key={index} className="field">
                        <span>Ejemplo para {`{{${index + 1}}}`}</span>
                        <input value={value} onChange={(event) => setExamples((current) => current.map((item, i) => (i === index ? event.target.value : item)))} maxLength={200} />
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <div className="field" style={{ marginBottom: 6 }}>
                  <span>Vista previa en WhatsApp</span>
                </div>
                <div className="wa-prev">
                  <div className="mrow">
                    <div className="bub b-in">
                      <span className="tpl-tag">{demo ? "Clínica Demo" : "Tu clínica"}</span>
                      <p className="btext">{body.trim() ? fill(body, examples) : "Escribe el mensaje para ver cómo lo recibirá el paciente."}</p>
                      <div className="bmeta">
                        <span className="mono">10:30</span>
                      </div>
                    </div>
                  </div>
                  <span className="hint">Las variables se muestran con los ejemplos que Meta usa para revisar.</span>
                </div>
              </div>
            </div>
            <div className="modal-f">
              <button type="button" className="btn btn-l" onClick={() => setOpen(false)}>
                Cancelar
              </button>
              <button type="button" className="btn btn-p btn-l" disabled={!canSubmit || saving} onClick={() => void submit()}>
                {saving ? "Enviando…" : "Enviar a revisión de Meta"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
