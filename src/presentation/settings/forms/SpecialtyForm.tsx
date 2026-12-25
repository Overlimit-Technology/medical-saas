"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, RotateCcw } from "lucide-react";
import { NOTE_FORMATS, NOTE_FORMAT_KEYS, SPECIALTY_LABEL, type AttentionBlock, type AttentionField, type AttentionFieldKind, type AttentionTypeDef, type NoteFormat } from "@/lib/clinical/attentionTypes";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Button, Field, Input, Select } from "@/presentation/ui";
import { Banner, Choice, Fold, ItemList, ItemRow, SaveBar, SettingCard, SettingPage, SettingWait, ToggleRow, request, withCurrent } from "../kit";
import { OptionsEditor, Questions, RowActions, move, optionsProblem, same, uid } from "./Questions";

type Version = { version: number; active: boolean; summary: string; blocks: AttentionBlock[]; noteFormat: NoteFormat | null; durationMinutes: number | null; createdAt: string; author: string };
type Detail = { factory: AttentionTypeDef; current: AttentionTypeDef; customized: boolean; version: number; versions: Version[] };
type Draft = { blocks: AttentionBlock[]; noteFormat: NoteFormat; durationMinutes: number };

const KIND: Record<AttentionFieldKind, string> = {
  text: "Texto corto",
  longtext: "Texto largo",
  number: "Número",
  checkbox: "Sí o no",
  list: "Elegir una",
  checklist: "Elegir varias",
  scale: "Escala",
  date: "Fecha",
  chips: "Lista para ir agregando",
  mealtimes: "Comidas del día",
  portions: "Tabla de porciones",
  facemap: "Mapa de la cara",
  odontogram: "Odontograma",
};
/** Los especiales se conservan si ya están, pero no se ofrecen para una pregunta nueva. */
const NEW_KINDS: AttentionFieldKind[] = ["text", "longtext", "number", "checkbox", "list", "checklist", "scale", "date", "chips"];
const hasOptions = (k: string) => k === "list" || k === "checklist" || k === "chips";
const SCALES = [[0, 10], [1, 10], [1, 5], [0, 5], [0, 3]].map(([a, b]) => ({ value: `${a}-${b}`, label: `De ${a} a ${b}` }));

const NOTE: Record<NoteFormat, { label: string; hint: string }> = {
  soap: { label: "En 4 partes", hint: "Qué cuenta, qué ves, qué piensas y qué harás (SOAP)." },
  dap: { label: "En 3 partes", hint: "Qué pasó, qué piensas y qué sigue (DAP)." },
  birp: { label: "Por sesión", hint: "Cómo llegó, qué hiciste, cómo respondió y qué sigue (BIRP)." },
  free: { label: "Libre", hint: "Un solo espacio para escribir." },
  none: { label: "Sin nota", hint: "Solo las preguntas de arriba." },
};

const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const draftOf = (d: Detail): Draft => ({ blocks: copy(d.current.blocks), noteFormat: d.current.noteFormat, durationMinutes: d.current.durationMinutes });
export const questionCount = (n: number) => `${n} ${n === 1 ? "pregunta" : "preguntas"}`;

function answer(f: AttentionField) {
  const given = (f.options ?? []).map((o) => o.trim()).filter(Boolean);
  if (hasOptions(f.kind) && given.length) return `${KIND[f.kind]}: ${given.join(", ")}`;
  if (f.kind === "list" || f.kind === "checklist") return `${KIND[f.kind]}: faltan las respuestas`;
  if (f.kind === "scale") return `De ${f.min ?? 0} a ${f.max ?? 10}`;
  if (f.kind === "number" && f.unit) return `Número, en ${f.unit}`;
  return KIND[f.kind];
}

/** Lo que falta antes de guardar, dicho con el nombre de la pregunta. */
function problem(blocks: AttentionBlock[]): string | null {
  for (const b of blocks) {
    if (!b.title.trim()) return "Una parte no tiene nombre.";
    for (const f of b.fields) if (f.label.trim() && (f.kind === "list" || f.kind === "checklist")) {
      const bad = optionsProblem(f.label.trim(), f.options ?? []);
      if (bad) return bad;
    }
  }
  return null;
}

/** Cambiar lo que se pregunta en un tipo de atención. Lo ya anotado en fichas anteriores no cambia. */
export default function SpecialtyForm({ typeKey, onBack }: { typeKey: string; onBack: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const url = `/api/attention-types/schemas/${encodeURIComponent(typeKey)}`;
  const [detail, setDetail] = useState<Detail | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const apply = (d: Detail) => {
    setDetail(d);
    setDraft(draftOf(d));
  };
  const load = useCallback(async () => {
    setError(null);
    const res = await request<{ item: Detail }>(url);
    if (res.ok) apply(res.data.item);
    else setError(res.error);
  }, [url]);
  useEffect(() => void load(), [load]);

  const dirty = Boolean(detail && draft && !same(draft, draftOf(detail)));
  const back = async () => {
    if (dirty && !(await confirm({ title: "¿Salir sin guardar?", message: "Los cambios de esta ficha se pierden.", confirmLabel: "Salir sin guardar", tone: "danger" }))) return;
    onBack();
  };
  const page = { back: { label: "Fichas y documentos", onClick: () => void back() } };
  if (!detail || !draft) return <SettingPage title="Ficha" lead="Lo que se pregunta al atender." {...page}><SettingWait error={error} onRetry={() => void load()} shape="list" /></SettingPage>;

  const { factory } = detail;
  const steps = factory.steps ?? [];
  const setBlocks = (blocks: AttentionBlock[]) => setDraft({ ...draft, blocks });
  const setBlock = (id: string, patch: Partial<AttentionBlock>) => setBlocks(draft.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  async function save() {
    if (!detail || !draft) return;
    // Una pregunta sin escribir o una parte vacía no se guardan.
    const blocks = draft.blocks
      .map((b) => ({ ...b, fields: b.fields.filter((f) => f.label.trim()).map((f) => (hasOptions(f.kind) ? { ...f, options: (f.options ?? []).map((o) => o.trim()).filter(Boolean) } : f)) }))
      .filter((b) => b.fields.length);
    const bad = problem(blocks);
    if (bad) return toast({ message: bad, tone: "error" });
    setBusy(true);
    const res = await request<{ item: Detail }>(url, "PUT", {
      blocks,
      noteFormat: draft.noteFormat !== factory.noteFormat ? draft.noteFormat : null,
      durationMinutes: draft.durationMinutes !== factory.durationMinutes ? draft.durationMinutes : null,
      baseVersion: detail.version,
    });
    setBusy(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    apply(res.data.item);
    toast({ message: "Ficha guardada. Se usa desde la próxima atención.", tone: "success" });
  }
  async function original() {
    if (!detail || !(await confirm({ title: "¿Volver a la ficha original?", message: "Vuelven las preguntas con las que venía Zensya. Lo ya anotado no cambia, y tu versión queda guardada en las anteriores.", confirmLabel: "Volver a la original" }))) return;
    setBusy(true);
    const res = await request<{ item: Detail }>(`${url}?base=${detail.version}`, "DELETE");
    setBusy(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    apply(res.data.item);
    toast({ message: "Listo, volvió a la original.", tone: "success" });
  }
  function addPart() {
    if (!draft) return;
    const id = uid("b");
    setBlocks([...draft.blocks, { id, title: "", ...(steps.length ? { step: steps[steps.length - 1].id } : {}), fields: [] }]);
    setOpen(id);
  }
  const place = (b: AttentionBlock) => (b.placement === "intake" ? "se llena al comenzar" : b.placement === "closure" ? "se llena al cerrar" : (steps.find((s) => s.id === b.step)?.label ?? null));
  const kinds = (f: AttentionField) => (NEW_KINDS.includes(f.kind) ? NEW_KINDS : [f.kind, ...NEW_KINDS]).map((k) => ({ value: k as string, label: KIND[k] }));

  return (
    <SettingPage
      title={factory.name}
      lead={`${SPECIALTY_LABEL[factory.specialty]}. Lo que cambies se usa desde la próxima atención; lo ya anotado queda igual.`}
      {...page}
      actions={detail.customized ? <Button variant="ghost" icon={RotateCcw} disabled={busy} onClick={() => void original()}>Volver a la original</Button> : undefined}
    >
      <SettingCard
        title="Lo que se pregunta"
        hint={factory.classicStages ? "Además de los signos vitales, el examen, el diagnóstico y la receta, que siempre están." : "Toca una parte para ver y cambiar sus preguntas."}
        action={draft.blocks.length < 12 ? <Button variant="secondary" icon={Plus} onClick={addPart}>Agregar parte</Button> : null}
      >
        {draft.blocks.length ? (
          <ItemList label="Partes de la ficha">
            {draft.blocks.map((b, at) => (
              <ItemRow key={b.id} title={b.title.trim() || "Parte nueva"} detail={[b.fields.length ? questionCount(b.fields.length) : "Sin preguntas todavía", place(b)].filter(Boolean).join(" · ")} open={open === b.id} onToggle={() => setOpen(open === b.id ? null : b.id)}>
                <Field label="Nombre de esta parte" className="max-w-[460px]"><Input value={b.title} maxLength={60} autoFocus={!b.title} placeholder="Hábitos" onChange={(e) => setBlock(b.id, { title: e.target.value })} /></Field>
                <Questions
                  label={`Preguntas de ${b.title || "esta parte"}`}
                  items={b.fields}
                  onChange={(fields) => setBlock(b.id, { fields })}
                  kinds={kinds}
                  kindOf={(f) => f.kind}
                  setKind={(f, k) => ({ kind: k as AttentionFieldKind, ...(k === "scale" ? { min: f.min ?? 0, max: f.max ?? 10 } : {}), ...((k === "list" || k === "checklist") && !f.options?.length ? { options: ["", ""] } : {}), ...(k === "longtext" ? { width: "full" as const, carry: undefined } : {}) })}
                  detail={answer}
                  blank={(): AttentionField => ({ id: uid("f"), label: "", kind: "text" })}
                  max={30}
                  extra={(f, set) => (
                    <>
                      {hasOptions(f.kind) ? <OptionsEditor options={f.options ?? []} label={f.kind === "chips" ? "Sugerencias (opcional)" : undefined} hint={f.kind === "chips" ? "Aparecen para tocarlas; también se puede escribir otra." : undefined} onChange={(options) => set({ options })} /> : null}
                      {f.kind === "number" ? <Field label="¿En qué se mide? (opcional)" className="max-w-[220px]"><Input value={f.unit ?? ""} maxLength={12} placeholder="kg, cm, minutos" onChange={(e) => set({ unit: e.target.value || undefined })} /></Field> : null}
                      {f.kind === "scale" ? <Choice label="¿Qué escala?" value={`${f.min ?? 0}-${f.max ?? 10}`} options={SCALES.some((s) => s.value === `${f.min ?? 0}-${f.max ?? 10}`) ? SCALES : [...SCALES, { value: `${f.min ?? 0}-${f.max ?? 10}`, label: `De ${f.min ?? 0} a ${f.max ?? 10}` }]} onChange={(v) => { const [min, max] = v.split("-").map(Number); set({ min, max }); }} /> : null}
                      {f.showIf ? (
                        <p className="text-[14.5px] leading-relaxed text-ink-2">
                          Aparece solo si «{draft.blocks.flatMap((x) => x.fields).find((x) => x.id === f.showIf?.id)?.label ?? "una pregunta que ya no está"}» es «{[f.showIf.value].flat().join("» o «")}».{" "}
                          <button type="button" className="font-semibold text-accent-strong hover:underline" onClick={() => set({ showIf: undefined })}>Mostrarla siempre</button>
                        </p>
                      ) : null}
                      {f.kind !== "longtext" ? <ToggleRow title="Mostrar lo que se anotó la última vez" hint="Aparece al lado, para comparar." checked={Boolean(f.carry)} onChange={(v) => set({ carry: v || undefined })} /> : null}
                      <Field label="Ayuda para quien la llena (opcional)"><Input value={f.help ?? ""} maxLength={200} placeholder="0 sin dolor, 10 el peor dolor" onChange={(e) => set({ help: e.target.value || undefined })} /></Field>
                    </>
                  )}
                />
                {steps.length && !b.placement ? <Field label="¿En qué momento se llena?" className="max-w-[320px]"><Select value={b.step ?? ""} ariaLabel="Momento de la atención" options={steps.map((s) => ({ value: s.id, label: s.label }))} onChange={(step) => setBlock(b.id, { step })} /></Field> : null}
                <RowActions at={at} count={draft.blocks.length} onMove={(to) => setBlocks(move(draft.blocks, at, to))} onRemove={() => setBlocks(draft.blocks.filter((x) => x.id !== b.id))} removeLabel="Quitar esta parte" />
              </ItemRow>
            ))}
          </ItemList>
        ) : (
          <p className="zs-inset rounded-2xl px-4 py-3.5 text-[14.5px] leading-relaxed text-ink-2">Hoy solo tiene el motivo y la nota. Agrega una parte si quieres preguntar algo más.</p>
        )}
      </SettingCard>

      <SettingCard title="La nota y la duración">
        <Choice label="¿Cómo se escribe la nota?" cards value={draft.noteFormat} options={NOTE_FORMAT_KEYS.map((k) => ({ value: k, label: NOTE[k]?.label ?? NOTE_FORMATS[k].label, hint: NOTE[k]?.hint }))} onChange={(noteFormat) => setDraft({ ...draft, noteFormat })} />
        <Choice label="¿Cuánto dura normalmente?" value={draft.durationMinutes} options={withCurrent([15, 20, 30, 45, 60, 90].map((m) => ({ value: m, label: `${m} min` })), draft.durationMinutes, (m) => `${m} min`)} onChange={(durationMinutes) => setDraft({ ...draft, durationMinutes })} />
      </SettingCard>

      {detail.versions.length ? (
        <Fold title={`Cómo estaba antes (${detail.versions.length})`}>
          <ul className="flex flex-col gap-4">
            {detail.versions.map((v) => (
              <li key={v.version} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <span className="min-w-0 flex-1 basis-[240px]">
                  <span className="block text-[15px] font-semibold text-ink">{day(v.createdAt)}{v.author ? ` · ${v.author}` : ""}</span>
                  <span className="block text-[14px] leading-relaxed text-ink-2">{v.summary}</span>
                </span>
                {v.active && v.version !== detail.version ? (
                  <Button size="sm" variant="secondary" onClick={() => { setDraft({ blocks: copy(v.blocks), noteFormat: v.noteFormat ?? factory.noteFormat, durationMinutes: v.durationMinutes ?? factory.durationMinutes }); window.scrollTo({ top: 0, behavior: "smooth" }); toast({ message: "Así estaba. Guarda para dejarla de nuevo.", tone: "info" }); }}>Volver a esta</Button>
                ) : v.version === detail.version ? <span className="text-[14px] text-ink-2">La de ahora</span> : null}
              </li>
            ))}
          </ul>
        </Fold>
      ) : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <SaveBar dirty={dirty} saving={busy} onSave={() => void save()} onDiscard={() => setDraft(draftOf(detail))} />
    </SettingPage>
  );
}
