"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, History, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Badge, Button, Field, IconButton, Input, Select, SidePanel, useConfirm, useToast } from "@/presentation/ui";
import {
  NOTE_FORMATS,
  NOTE_FORMAT_KEYS,
  type AttentionBlock,
  type AttentionField,
  type AttentionFieldKind,
  type AttentionTypeDef,
  type NoteFormat,
} from "@/lib/clinical/attentionTypes";

type Row = {
  key: string;
  specialty: string;
  specialtyLabel: string;
  name: string;
  description: string;
  classicStages: boolean;
  fields: number;
  customized: boolean;
  version: number;
  updatedAt: string | null;
  updatedBy: string;
};

type Version = {
  version: number;
  active: boolean;
  summary: string;
  blocks: AttentionBlock[];
  noteFormat: NoteFormat | null;
  durationMinutes: number | null;
  createdAt: string;
  author: string;
};
type Detail = { factory: AttentionTypeDef; current: AttentionTypeDef; customized: boolean; version: number; versions: Version[] };

const KIND_LABEL: Record<AttentionFieldKind, string> = {
  text: "Texto corto",
  longtext: "Texto largo",
  number: "Número",
  checkbox: "Sí / no",
  list: "Lista (una opción)",
  checklist: "Lista (varias)",
  scale: "Escala",
  date: "Fecha",
  chips: "Etiquetas",
  mealtimes: "Tiempos de comida",
  portions: "Tabla de porciones",
  facemap: "Mapa facial (estética)",
  odontogram: "Odontograma (dental)",
};
/** Los tipos especiales de nutrición se conservan si ya están, pero no se ofrecen para campos nuevos. */
const NEW_KINDS: AttentionFieldKind[] = ["text", "longtext", "number", "checkbox", "list", "checklist", "scale", "date", "chips"];

const uid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
const move = <T,>(list: T[], from: number, to: number) => {
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
};
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * XC13 · Fichas por especialidad. Administración ajusta los bloques y campos de cada tipo de atención de fábrica
 * para su sede, sin programar. Cada guardado es una versión nueva; las atenciones ya registradas no cambian.
 */
export default function AttentionSchemasTab() {
  const [items, setItems] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [specialty, setSpecialty] = useState("all");

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch("/api/attention-types/schemas", { cache: "no-store" }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { ok?: boolean; items?: Row[]; error?: string } | null;
    if (!json?.ok || !json.items) return setError(json?.error ?? "No se pudieron cargar las fichas.");
    setItems(json.items);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const specialties = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of items ?? []) seen.set(r.specialty, r.specialtyLabel);
    return Array.from(seen.entries());
  }, [items]);
  const groups = useMemo(
    () =>
      specialties
        .filter(([s]) => specialty === "all" || s === specialty)
        .map(([s, label]) => ({ s, label, rows: (items ?? []).filter((r) => r.specialty === s) })),
    [items, specialties, specialty],
  );

  if (error) return <p className="rounded-xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger">{error}</p>;
  if (!items) return <div className="py-8 text-center text-sm text-ink-3">Cargando fichas...</div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-2">
          Ajusta los bloques y campos que llena cada profesional según el tipo de atención. Los cambios valen para esta sede, quedan como una versión nueva y no
          tocan las atenciones ya registradas.
        </p>
        <div className="w-56">
          <Select
            value={specialty}
            onChange={setSpecialty}
            ariaLabel="Especialidad"
            size="sm"
            options={[{ value: "all", label: "Todas las especialidades" }, ...specialties.map(([value, label]) => ({ value, label }))]}
          />
        </div>
      </div>

      {groups.map((g) => (
        <section key={g.s}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-3">{g.label}</h3>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {g.rows.map((r) => (
              <li key={r.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-ink">{r.name}</p>
                    {r.customized ? <Badge tone="accent">Ajustada · versión {r.version}</Badge> : <Badge>De fábrica</Badge>}
                  </div>
                  <p className="text-xs text-ink-3">
                    {r.description} · {r.fields} {r.fields === 1 ? "campo" : "campos"}
                    {r.classicStages ? " · además, las etapas de medicina (signos vitales, examen, diagnóstico y receta)" : ""}
                    {r.customized && r.updatedAt ? ` · ${when(r.updatedAt)}${r.updatedBy ? `, ${r.updatedBy}` : ""}` : ""}
                  </p>
                </div>
                <Button variant="secondary" size="sm" icon={Pencil} onClick={() => setOpenKey(r.key)}>
                  Editar campos
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {openKey ? (
        <SchemaEditor
          typeKey={openKey}
          onClose={() => setOpenKey(null)}
          onSaved={() => {
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

type Draft = { blocks: AttentionBlock[]; noteFormat: NoteFormat; durationMinutes: number };

function SchemaEditor({ typeKey, onClose, onSaved }: { typeKey: string; onClose: () => void; onSaved: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const toast = useToast();
  const confirm = useConfirm();

  const apply = (d: Detail) => {
    setDetail(d);
    setDraft({ blocks: clone(d.current.blocks), noteFormat: d.current.noteFormat, durationMinutes: d.current.durationMinutes });
  };

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch(`/api/attention-types/schemas/${encodeURIComponent(typeKey)}`, { cache: "no-store" }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { ok?: boolean; item?: Detail; error?: string } | null;
    if (!json?.ok || !json.item) return setError(json?.error ?? "No se pudo cargar la ficha.");
    apply(json.item);
  }, [typeKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const steps = detail?.factory.steps ?? [];
  const fieldsBefore = (b: number, f: number) => (draft?.blocks ?? []).flatMap((block, i) => (i < b ? block.fields : i === b ? block.fields.slice(0, f) : []));

  const setBlocks = (blocks: AttentionBlock[]) => setDraft((d) => (d ? { ...d, blocks } : d));
  const setBlock = (b: number, patch: Partial<AttentionBlock>) => draft && setBlocks(draft.blocks.map((x, i) => (i === b ? { ...x, ...patch } : x)));
  const setField = (b: number, f: number, patch: Partial<AttentionField>) =>
    draft && setBlock(b, { fields: draft.blocks[b].fields.map((x, i) => (i === f ? { ...x, ...patch } : x)) });

  const save = async () => {
    if (!draft || !detail) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/attention-types/schemas/${encodeURIComponent(typeKey)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        // Los campos sin nombre y los bloques que quedan vacíos no se guardan.
        blocks: draft.blocks.map((x) => ({ ...x, fields: x.fields.filter((fl) => fl.label.trim()) })).filter((x) => x.fields.length),
        noteFormat: draft.noteFormat !== detail.factory.noteFormat ? draft.noteFormat : null,
        durationMinutes: draft.durationMinutes !== detail.factory.durationMinutes ? draft.durationMinutes : null,
        baseVersion: detail.version,
      }),
    }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { ok?: boolean; item?: Detail; error?: string } | null;
    setBusy(false);
    if (!json?.ok || !json.item) {
      setError(json?.error ?? "No se pudo guardar.");
      if (res?.status === 409) void load();
      return;
    }
    apply(json.item);
    toast({ tone: "success", message: `Ficha guardada (versión ${json.item.version}).` });
    onSaved();
  };

  const reset = async () => {
    if (!detail) return;
    const yes = await confirm({
      title: "¿Volver a la ficha de fábrica?",
      message: "Los profesionales verán de nuevo los campos originales. El ajuste queda en el historial y las atenciones registradas no cambian.",
      confirmLabel: "Volver a la de fábrica",
      tone: "danger",
    });
    if (!yes) return;
    setBusy(true);
    const res = await fetch(`/api/attention-types/schemas/${encodeURIComponent(typeKey)}?base=${detail.version}`, { method: "DELETE" }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { ok?: boolean; item?: Detail; error?: string } | null;
    setBusy(false);
    if (!json?.ok || !json.item) return toast({ tone: "error", message: json?.error ?? "No se pudo volver a la ficha de fábrica." });
    apply(json.item);
    toast({ tone: "success", message: "Se volvió a la ficha de fábrica." });
    onSaved();
  };

  const title = detail ? `${detail.factory.name}` : "Ficha";
  return (
    <SidePanel
      open
      onClose={onClose}
      width={760}
      title={title}
      description={
        detail
          ? detail.customized
            ? `Ajustada para la sede · versión ${detail.version}`
            : "Ficha de fábrica: al guardar queda la versión ajustada de la sede."
          : undefined
      }
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          {error ? <p className="w-full text-sm text-danger">{error}</p> : null}
          {detail?.customized ? (
            <Button variant="ghost" icon={RotateCcw} onClick={() => void reset()} disabled={busy}>
              Volver a la de fábrica
            </Button>
          ) : null}
          <div className="ml-auto flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cerrar
            </Button>
            <Button onClick={() => void save()} loading={busy} disabled={!draft}>
              Guardar versión
            </Button>
          </div>
        </div>
      }
    >
      {!draft || !detail ? (
        <div className="py-8 text-center text-sm text-ink-3">{error ?? "Cargando..."}</div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Formato de la nota">
              <Select
                value={draft.noteFormat}
                onChange={(v) => setDraft({ ...draft, noteFormat: v as NoteFormat })}
                ariaLabel="Formato de la nota"
                options={NOTE_FORMAT_KEYS.map((k) => ({ value: k, label: k === "none" ? "Sin nota (flujo guiado)" : NOTE_FORMATS[k].label }))}
              />
            </Field>
            <Field label="Duración sugerida (min)">
              <Input
                type="number"
                min={5}
                max={480}
                value={draft.durationMinutes}
                onChange={(e) => setDraft({ ...draft, durationMinutes: Math.max(5, Math.min(480, Number(e.target.value) || 5)) })}
              />
            </Field>
          </div>
          {detail.factory.classicStages ? (
            <p className="rounded-xl bg-surface-2 p-3 text-xs text-ink-2">
              Este tipo usa además las etapas de medicina (signos vitales, examen, diagnóstico y receta), que no se editan aquí.
            </p>
          ) : null}

          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-ink">Bloques y campos</h4>
            <div className="flex gap-2">
              {detail.versions.length ? (
                <Button variant="ghost" size="sm" icon={History} onClick={() => setShowVersions((v) => !v)}>
                  Versiones ({detail.versions.length})
                </Button>
              ) : null}
              <Button
                variant="soft"
                size="sm"
                icon={Plus}
                disabled={draft.blocks.length >= 12}
                onClick={() =>
                  setBlocks([
                    ...draft.blocks,
                    {
                      id: uid("b"),
                      title: "Bloque nuevo",
                      ...(steps.length ? { step: steps[0].id } : {}),
                      fields: [{ id: uid("f"), label: "", kind: "text" }],
                    },
                  ])
                }
              >
                Bloque
              </Button>
            </div>
          </div>

          {showVersions ? (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {detail.versions.map((v) => (
                <li key={v.version} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <span className="font-medium text-ink">Versión {v.version}</span>
                  {!v.active ? <Badge>De fábrica</Badge> : null}
                  <span className="text-xs text-ink-3">
                    {when(v.createdAt)}
                    {v.author ? ` · ${v.author}` : ""}
                  </span>
                  <span className="w-full text-xs text-ink-2">{v.summary}</span>
                  {v.active ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setDraft({
                          blocks: clone(v.blocks),
                          noteFormat: v.noteFormat ?? detail.factory.noteFormat,
                          durationMinutes: v.durationMinutes ?? detail.factory.durationMinutes,
                        });
                        setShowVersions(false);
                        toast({ tone: "info", message: `Se cargó la versión ${v.version}. Guarda para dejarla vigente.` });
                      }}
                    >
                      Cargar en el editor
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          {draft.blocks.length === 0 ? <p className="text-sm text-ink-3">Sin bloques: el profesional llena solo el motivo y la nota.</p> : null}

          {draft.blocks.map((block, b) => (
            <section key={block.id} className="rounded-2xl border border-line bg-surface-2/60 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-[200px] flex-1">
                  <Input value={block.title} onChange={(e) => setBlock(b, { title: e.target.value })} aria-label="Título del bloque" />
                </div>
                {steps.length && !block.placement ? (
                  <div className="w-44">
                    <Select
                      value={block.step ?? ""}
                      onChange={(v) => setBlock(b, { step: v })}
                      ariaLabel="Paso"
                      size="sm"
                      options={steps.map((s) => ({ value: s.id, label: s.label }))}
                    />
                  </div>
                ) : null}
                {block.placement ? <Badge>{block.placement === "intake" ? "Con los antecedentes" : "En el cierre"}</Badge> : null}
                <IconButton icon={ArrowUp} label="Subir bloque" size="sm" onClick={() => setBlocks(move(draft.blocks, b, b - 1))} />
                <IconButton icon={ArrowDown} label="Bajar bloque" size="sm" onClick={() => setBlocks(move(draft.blocks, b, b + 1))} />
                <IconButton icon={Trash2} label="Quitar bloque" size="sm" onClick={() => setBlocks(draft.blocks.filter((_, i) => i !== b))} />
              </div>

              <div className="mt-3 space-y-2">
                {block.fields.map((field, f) => {
                  const target = field.showIf ? fieldsBefore(b, f).find((x) => x.id === field.showIf!.id) : null;
                  return (
                    <div key={field.id} className="rounded-xl bg-surface p-3 ring-1 ring-line">
                      <div className="grid gap-2 sm:grid-cols-[1fr_180px_auto]">
                        <Input
                          value={field.label}
                          onChange={(e) => setField(b, f, { label: e.target.value })}
                          placeholder="Nombre del campo"
                          aria-label="Nombre del campo"
                        />
                        <Select
                          value={field.kind}
                          ariaLabel="Tipo de campo"
                          size="sm"
                          onChange={(v) => {
                            const kind = v as AttentionFieldKind;
                            setField(b, f, {
                              kind,
                              ...(kind === "scale" ? { min: field.min ?? 0, max: field.max ?? 10 } : {}),
                              ...((kind === "list" || kind === "checklist") && !field.options?.length ? { options: ["Sí", "No"] } : {}),
                            });
                          }}
                          options={(NEW_KINDS.includes(field.kind) ? NEW_KINDS : [field.kind, ...NEW_KINDS]).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
                        />
                        <div className="flex items-center gap-1">
                          <IconButton icon={ArrowUp} label="Subir campo" size="sm" onClick={() => setBlock(b, { fields: move(block.fields, f, f - 1) })} />
                          <IconButton icon={ArrowDown} label="Bajar campo" size="sm" onClick={() => setBlock(b, { fields: move(block.fields, f, f + 1) })} />
                          <IconButton
                            icon={Trash2}
                            label="Quitar campo"
                            size="sm"
                            onClick={() => setBlock(b, { fields: block.fields.filter((_, i) => i !== f) })}
                          />
                        </div>
                      </div>
                      {field.kind === "list" || field.kind === "checklist" || field.kind === "chips" ? (
                        <div className="mt-2">
                          <Input
                            key={`${field.id}-${(field.options ?? []).join("|")}`}
                            defaultValue={(field.options ?? []).join(", ")}
                            onBlur={(e) =>
                              setField(b, f, {
                                options: e.target.value
                                  .split(",")
                                  .map((o) => o.trim())
                                  .filter(Boolean)
                                  .slice(0, 20),
                              })
                            }
                            placeholder={field.kind === "chips" ? "Sugerencias separadas por coma (opcional)" : "Opciones separadas por coma"}
                            aria-label="Opciones"
                          />
                        </div>
                      ) : null}
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-ink-2">
                        {field.kind === "number" ? (
                          <div className="w-36">
                            <Input
                              value={field.unit ?? ""}
                              onChange={(e) => setField(b, f, { unit: e.target.value.slice(0, 12) || undefined })}
                              placeholder="Unidad (kg, cm...)"
                              aria-label="Unidad"
                            />
                          </div>
                        ) : null}
                        {field.kind === "scale" ? (
                          <span className="flex items-center gap-1.5">
                            De
                            <span className="w-20">
                              <Input
                                type="number"
                                value={field.min ?? 0}
                                onChange={(e) => setField(b, f, { min: Math.trunc(Number(e.target.value)) })}
                                aria-label="Mínimo"
                              />
                            </span>
                            a
                            <span className="w-20">
                              <Input
                                type="number"
                                value={field.max ?? 10}
                                onChange={(e) => setField(b, f, { max: Math.trunc(Number(e.target.value)) })}
                                aria-label="Máximo"
                              />
                            </span>
                          </span>
                        ) : null}
                        {field.kind !== "longtext" ? (
                          <label className="inline-flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={Boolean(field.carry)}
                              onChange={(e) => setField(b, f, { carry: e.target.checked || undefined })}
                              className="accent-accent"
                            />
                            Mostrar el valor anterior
                          </label>
                        ) : null}
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={field.width === "full"}
                            onChange={(e) => setField(b, f, { width: e.target.checked ? "full" : undefined })}
                            className="accent-accent"
                          />
                          Ancho completo
                        </label>
                        {field.showIf ? (
                          <span className="inline-flex items-center gap-1">
                            <Badge>
                              Se muestra si «{target?.label ?? "campo quitado"}» es «{field.showIf.value}»
                            </Badge>
                            <button type="button" className="text-ink-3 underline hover:text-ink" onClick={() => setField(b, f, { showIf: undefined })}>
                              Mostrar siempre
                            </button>
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-2">
                        <Input
                          value={field.help ?? ""}
                          onChange={(e) => setField(b, f, { help: e.target.value.slice(0, 200) || undefined })}
                          placeholder="Ayuda para el profesional (opcional)"
                          aria-label="Ayuda"
                        />
                      </div>
                    </div>
                  );
                })}
                <Button
                  variant="ghost"
                  size="sm"
                  icon={Plus}
                  disabled={block.fields.length >= 30}
                  onClick={() => setBlock(b, { fields: [...block.fields, { id: uid("f"), label: "", kind: "text" }] })}
                >
                  Campo
                </Button>
              </div>
            </section>
          ))}
        </div>
      )}
    </SidePanel>
  );
}
