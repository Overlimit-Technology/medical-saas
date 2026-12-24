"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SeparatorHorizontal, Trash2 } from "lucide-react";
import { TEMPLATE_VARIABLES, type FieldType } from "@/domain/form-templates/entities/FormTemplate";
import { DOCUMENT_VARIABLES, type DocumentTemplateType } from "@/lib/documents/documentTemplate";
import { LinkIfAllowed } from "@/presentation/shell/LinkIfAllowed";
import WysiwygEditor, { type WysiwygEditorApi } from "@/presentation/common/WysiwygEditor";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { useClinicBranding } from "@/presentation/common/useClinicBranding";
import { Button, Field, Input, Select } from "@/presentation/ui";
import { Choice, Fold, PickMany, SaveBar, SettingCard, SettingPage, SettingWait, ToggleRow, request, type SaveState } from "../kit";
import { DOCS, STARTERS, STARTER_QUESTIONS, dataFor, isText, type Doc, type ServerField } from "./documents";
import { DocumentPreview } from "./DocumentPreview";
import { OptionsEditor, Questions, optionsProblem, same, uid } from "./Questions";

type Question = Omit<ServerField, "position"> & { id: string };
type Draft = { name: string; includeLogo: boolean; body: string; questions: Question[] };
type Version = { version: number; createdAt: string; author: string; body: string | null };

const KIND: Record<FieldType, string> = { TEXT: "Texto corto", TEXTAREA: "Texto largo", NUMBER: "Número", BOOLEAN: "Sí o no", SELECT: "Elegir una", DATE: "Fecha", VARIABLE: "Se pone solo", SIGNATURE: "Firma" };
const KINDS = (Object.keys(KIND) as FieldType[]).map((value) => ({ value: value as string, label: KIND[value] }));
const AUTO = Object.entries(TEMPLATE_VARIABLES).map(([value, label]) => ({ value, label }));
const EDITOR_DATA = DOCUMENT_VARIABLES.map((v) => ({ key: v.key, label: v.label, example: v.example }));
const day = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));

const options = (q: Question) => (q.options ?? "").split(",");
const answer = (q: Question) => {
  if (q.fieldType === "VARIABLE") return `Se pone solo: ${TEMPLATE_VARIABLES[q.options ?? ""] ?? "elige qué dato"}`;
  if (q.fieldType === "SIGNATURE") return q.options === "doctor" ? "Firma del profesional" : "Firma del paciente";
  const how = q.fieldType === "SELECT" ? `Elegir una: ${options(q).map((o) => o.trim()).filter(Boolean).join(", ") || "faltan las respuestas"}` : KIND[q.fieldType];
  return q.isRequired ? `${how} · obligatoria` : how;
};
const toDraft = (type: DocumentTemplateType, doc: Doc | null): Draft => ({
  name: doc?.name ?? "",
  includeLogo: doc?.includeLogo ?? true,
  body: doc ? (doc.body ?? "") : (STARTERS[type] ?? ""),
  questions: (doc ? doc.fields : (STARTER_QUESTIONS[type] ?? [])).map((f) => ({ id: uid("q"), label: f.label, fieldType: f.fieldType, isRequired: f.isRequired, options: f.options, defaultValue: f.defaultValue })),
});
const toFields = (questions: Question[]): ServerField[] =>
  questions
    .filter((q) => q.label.trim())
    .map((q, position) => ({
      label: q.label.trim(),
      fieldType: q.fieldType,
      isRequired: q.isRequired,
      defaultValue: q.defaultValue,
      position,
      options: q.fieldType === "SELECT" ? (q.options ?? "").split(",").map((o) => o.trim()).filter(Boolean).join(",") : q.options,
    }));

/** Crear o cambiar un documento: a la izquierda se escribe, a la derecha se ve cómo sale impreso. */
export default function DocumentEditor({ type, doc, admin, onBack, onSaved, onRemoved }: { type: DocumentTemplateType; doc: Doc | null; admin: boolean; onBack: () => void; onSaved: (id: string) => Promise<void>; onRemoved: () => Promise<void> }) {
  const def = DOCS[type];
  const text = isText(type, doc ? doc.body : "");
  const toast = useToast();
  const confirm = useConfirm();
  const brand = useClinicBranding();
  const [base, setBase] = useState<Draft>(() => toDraft(type, doc));
  const [draft, setDraft] = useState<Draft>(base);
  const [version, setVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [asked, setAsked] = useState<Asked>({ treatmentIds: [], attentionTypeKeys: [] });
  const touched = useRef(false);
  const editor = useRef<WysiwygEditorApi | null>(null);
  const onReady = useCallback((api: WysiwygEditorApi) => void (editor.current = api), []);
  const set = (patch: Partial<Draft>) => {
    touched.current = true;
    setDraft((d) => ({ ...d, ...patch }));
  };
  const data = useMemo(() => dataFor(type), [type]);
  const common = data.filter((v) => def.common.includes(v.key)).sort((a, b) => def.common.indexOf(a.key) - def.common.indexOf(b.key));
  const more = data.filter((v) => !def.common.includes(v.key));
  // Al abrir, el editor ordena el texto por dentro: eso no es un cambio de la persona.
  const dirty = touched.current && !same(draft, base);
  const used = doc?._count.clinicalRecords ?? 0;

  const docId = doc?.id ?? null;
  const docVersion = doc?.version ?? 0;
  useEffect(() => {
    if (!docId) return;
    void request<{ items: Version[] }>(`/api/form-templates/${docId}/versions`).then((r) => r.ok && setVersions(r.data.items));
  }, [docId, docVersion]);

  async function back() {
    if (dirty && !(await confirm({ title: "¿Salir sin guardar?", message: doc ? "Los cambios de este documento se pierden." : "Este documento todavía no se guarda.", confirmLabel: "Salir sin guardar", tone: "danger" }))) return;
    onBack();
  }
  function put(next: Draft) {
    setDraft(next);
    setVersion((v) => v + 1);
  }
  function problem(): string | null {
    if (!draft.name.trim()) return "Ponle un nombre al documento.";
    if (text) return draft.body.replace(/<(?!span)[^>]+>/g, "").trim() ? null : "El documento está en blanco.";
    const asks = draft.questions.filter((q) => q.label.trim());
    if (!asks.length) return "Agrega al menos una pregunta.";
    for (const q of asks) {
      if (q.fieldType === "VARIABLE" && !TEMPLATE_VARIABLES[q.options ?? ""]) return `Elige qué dato se pone solo en «${q.label.trim()}».`;
      const bad = q.fieldType === "SELECT" ? optionsProblem(q.label.trim(), options(q)) : null;
      if (bad) return bad;
    }
    return null;
  }

  async function save() {
    const bad = problem();
    if (bad) return toast({ message: bad, tone: "error" });
    const fields = toFields(draft.questions);
    const askChanged = !text && !same(fields, toFields(base.questions));
    // Con fichas ya llenadas, sus preguntas no se tocan: se guarda uno nuevo que toma su lugar.
    const replace = Boolean(doc && used && askChanged);
    if (replace && !(await confirm({ title: `Ya se usó en ${used} ${used === 1 ? "ficha" : "fichas"}`, message: "Lo ya llenado no cambia. Desde ahora, el equipo verá las preguntas nuevas.", confirmLabel: "Guardar los cambios" }))) return;
    setSaving(true);
    const fresh = !doc || replace;
    const body = { name: draft.name.trim(), includeLogo: draft.includeLogo };
    const res = fresh
      ? await request<{ item: { id: string } }>("/api/form-templates", "POST", { ...body, templateType: type, body: text ? draft.body : null, fields: text ? [] : fields, ...(replace && doc ? { replaces: doc.id } : {}) })
      : await request<{ item: { id: string } }>(`/api/form-templates/${doc.id}`, "PATCH", { ...body, ...(text ? { body: draft.body } : askChanged ? { fields } : {}) });
    if (res.ok && !doc && type === "CONSENT" && (asked.treatmentIds.length || asked.attentionTypeKeys.length)) {
      const extra = await request(`/api/form-templates/${res.data.item.id}/consent-requirements`, "PUT", asked);
      if (!extra.ok) toast({ message: `Se guardó, pero no cuándo se pide: ${extra.error}`, tone: "error" });
    }
    setSaving(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    touched.current = false;
    setBase(draft);
    toast({ message: doc ? "Documento guardado." : "Documento agregado.", tone: "success" });
    await onSaved(res.data.item.id);
  }
  async function remove() {
    if (!doc || !(await confirm({ title: `¿Eliminar «${doc.name}»?`, message: "Nadie más podrá usarlo. Los que ya entregaste se conservan.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    const res = await request(`/api/form-templates/${doc.id}`, "DELETE");
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    touched.current = false;
    toast({ message: "Documento eliminado.", tone: "success" });
    await onRemoved();
  }

  return (
    <SettingPage
      title={doc ? doc.name : def.fresh}
      lead={`${def.hint} ${def.where}`}
      wide
      back={{ label: "Fichas y documentos", onClick: () => void back() }}
      actions={doc ? <Button variant="ghost" icon={Trash2} className="!text-danger" onClick={() => void remove()}>Eliminar</Button> : undefined}
    >
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <SettingCard>
            <Field label="Nombre" hint="Así aparece para el equipo y arriba del documento."><Input value={draft.name} maxLength={120} autoFocus={!doc} placeholder={def.placeholder} onChange={(e) => set({ name: e.target.value })} /></Field>
            <ToggleRow
              title="Poner el logo de la clínica"
              hint={!brand.loading && !brand.logoUrl ? <>La clínica todavía no tiene logo. <LinkIfAllowed href="/configuracion/personalizacion" otherwise="Lo sube administración.">Súbelo aquí</LinkIfAllowed></> : undefined}
              checked={draft.includeLogo}
              onChange={(includeLogo) => set({ includeLogo })}
            />
          </SettingCard>
          {text ? (
            <SettingCard title="Lo que dice">
              <div>
                <p className="text-[14px] font-semibold text-ink">Datos que se ponen solos</p>
                <p className="mt-0.5 text-[14px] text-ink-2">Toca uno y se agrega donde estás escribiendo.</p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {common.map((v) => (
                    <button key={v.key} type="button" title={`Ejemplo: ${v.example}`} onMouseDown={(e) => e.preventDefault()} onClick={() => { touched.current = true; editor.current?.insertVariable(v.key); }} className="h-10 rounded-full border border-slate-200 bg-white px-3.5 text-[14px] font-medium text-ink transition hover:border-accent">
                      + {v.label}
                    </button>
                  ))}
                  {more.length ? <Select wrapperClassName="w-[190px]" value="" searchable ariaLabel="Más datos" placeholder="Más datos" options={more.map((v) => ({ value: v.key, label: v.label, hint: v.group }))} onChange={(k) => { if (!k) return; touched.current = true; editor.current?.insertVariable(k); }} /> : null}
                </div>
              </div>
              <WysiwygEditor
                key={version}
                content={draft.body}
                tables
                hideVariableBar
                variables={EDITOR_DATA}
                placeholder="Escribe aquí el documento."
                onReady={onReady}
                onFocus={() => (touched.current = true)}
                onChange={(body) => { setDraft((d) => ({ ...d, body })); if (!touched.current) setBase((b) => ({ ...b, body })); }}
              />
              <Button size="sm" variant="ghost" icon={SeparatorHorizontal} className="self-start" onClick={() => { touched.current = true; editor.current?.insertPageBreak(); }}>Empezar otra página aquí</Button>
            </SettingCard>
          ) : (
            <SettingCard title="Lo que se pregunta" hint="Toca una pregunta para cambiarla.">
              <Questions
                label="Preguntas del documento"
                items={draft.questions}
                onChange={(questions) => set({ questions })}
                kinds={() => KINDS}
                kindOf={(q) => q.fieldType}
                setKind={(q, k) => ({
                  fieldType: k as FieldType,
                  options: k === "SELECT" ? "," : k === "SIGNATURE" ? "patient" : k === "VARIABLE" ? "patient_full_name" : null,
                  isRequired: k === "SIGNATURE" || k === "VARIABLE" ? false : q.isRequired,
                  ...(q.label.trim() ? {} : k === "SIGNATURE" ? { label: "Firma del paciente" } : k === "VARIABLE" ? { label: "Nombre del paciente" } : {}),
                })}
                detail={answer}
                blank={(): Question => ({ id: uid("q"), label: "", fieldType: "TEXT", isRequired: false, options: null, defaultValue: null })}
                last={(q) => q.fieldType === "SIGNATURE"}
                max={40}
                maxLabel={200}
                extra={(q, change) =>
                  q.fieldType === "VARIABLE" ? (
                    <Field label="¿Qué dato?" className="max-w-[320px]"><Select value={q.options ?? ""} ariaLabel="Dato que se pone solo" options={AUTO} onChange={(v) => change({ options: v })} /></Field>
                  ) : q.fieldType === "SIGNATURE" ? (
                    <Choice label="¿Quién firma?" value={q.options === "doctor" ? "doctor" : "patient"} options={[{ value: "patient", label: "El paciente" }, { value: "doctor", label: "El profesional" }]} onChange={(v) => change({ options: v })} />
                  ) : (
                    <>
                      {q.fieldType === "SELECT" ? <OptionsEditor options={options(q)} onChange={(list) => change({ options: list.join(",") })} /> : null}
                      <ToggleRow title="Es obligatoria" hint="No se puede terminar sin responderla." checked={q.isRequired} onChange={(isRequired) => change({ isRequired })} />
                    </>
                  )
                }
              />
            </SettingCard>
          )}
          {type === "CONSENT" && text && admin ? <WhenAsked docId={doc?.id ?? null} value={asked} onChange={setAsked} /> : null}
          {versions.length > 1 ? (
            <Fold title={`Cómo estaba antes (${versions.length - 1})`}>
              <ul className="flex flex-col gap-3">
                {versions.slice(1).map((v) => (
                  <li key={v.version} className="flex flex-wrap items-center justify-between gap-3 text-[15px] text-ink">
                    <span>{day(v.createdAt)}{v.author ? ` · ${v.author}` : ""}</span>
                    {v.body && text ? <Button size="sm" variant="secondary" onClick={() => { touched.current = true; put({ ...draft, body: v.body ?? "" }); toast({ message: "Así estaba. Guarda para dejarlo de nuevo.", tone: "info" }); }}>Volver a este</Button> : null}
                  </li>
                ))}
              </ul>
            </Fold>
          ) : null}
        </div>
        <div className="min-w-0 lg:sticky lg:top-24">
          <SettingCard title="Así queda" hint="Con datos de ejemplo.">
            <DocumentPreview title={draft.name} clinic={brand.clinicName} logo={draft.includeLogo ? brand.logoUrl : null} {...(text ? { html: draft.body } : { questions: draft.questions.map((q, position) => ({ ...q, position })) })} />
          </SettingCard>
        </div>
      </div>
      <SaveBar dirty={dirty} show={!doc || dirty} note={doc ? undefined : "Todavía no está guardado"} label={doc ? undefined : "Guardar documento"} saving={saving} onSave={() => void save()} onDiscard={() => (doc ? (touched.current = false, put(base)) : void back())} />
    </SettingPage>
  );
}

type Asked = { treatmentIds: string[]; attentionTypeKeys: string[] };
type Option = { value: string; label: string };

/** Antes de qué se firma. En uno ya guardado, cada cambio queda al tiro. */
function WhenAsked({ docId, value, onChange }: { docId: string | null; value: Asked; onChange: (v: Asked) => void }) {
  const toast = useToast();
  const [lists, setLists] = useState<{ treatments: Option[]; types: Option[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<SaveState>("idle");

  const load = useCallback(async () => {
    setError(null);
    const [treatments, factory, own, now] = await Promise.all([
      request<{ items: Array<{ id: string; name: string }> }>("/api/treatments"),
      request<{ items: Array<{ key: string; name: string; specialtyLabel: string; inUse: boolean }> }>("/api/attention-types/schemas"),
      request<{ item: { types: Array<{ key: string; name: string; custom?: boolean }> } }>("/api/attention-types"),
      docId ? request<Asked>(`/api/form-templates/${docId}/consent-requirements`) : null,
    ]);
    if (!treatments.ok || !factory.ok || (now && !now.ok)) return setError("No pudimos cargar los tratamientos.");
    const saved: Asked = now?.ok ? { treatmentIds: now.data.treatmentIds, attentionTypeKeys: now.data.attentionTypeKeys } : { treatmentIds: [], attentionTypeKeys: [] };
    const types = factory.data.items.filter((t) => t.inUse || saved.attentionTypeKeys.includes(t.key)).map((t) => ({ value: t.key, label: `${t.specialtyLabel}: ${t.name}` }));
    const mine = own.ok ? own.data.item.types.filter((t) => t.custom).map((t) => ({ value: t.key, label: t.name })) : [];
    setLists({ treatments: treatments.data.items.map((t) => ({ value: t.id, label: t.name })), types: [...types, ...mine] });
    if (docId) onChange(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);
  useEffect(() => void load(), [load]);

  async function change(patch: Partial<Asked>) {
    const before = value;
    const next = { ...value, ...patch };
    onChange(next);
    if (!docId) return;
    setState("saving");
    const res = await request(`/api/form-templates/${docId}/consent-requirements`, "PUT", next);
    setState(res.ok ? "saved" : "idle");
    if (res.ok) return void window.setTimeout(() => setState("idle"), 1800);
    onChange(before);
    toast({ message: res.error, tone: "error" });
  }

  return (
    <SettingCard title="¿Cuándo se pide?" hint="La cita avisa si falta la firma, y la atención no empieza sin ella." action={state === "saving" ? <span role="status" className="text-[13px] text-ink-2">Guardando…</span> : state === "saved" ? <span role="status" className="text-[13px] text-ink-2">Guardado</span> : null}>
      {!lists ? (
        <SettingWait error={error} onRetry={() => void load()} />
      ) : (
        <>
          <PickMany label="Antes de estos tratamientos" placeholder="Agregar un tratamiento" options={lists.treatments} values={value.treatmentIds} onChange={(treatmentIds) => void change({ treatmentIds })} />
          <PickMany label="Antes de estas atenciones" placeholder="Agregar una atención" options={lists.types} values={value.attentionTypeKeys} onChange={(attentionTypeKeys) => void change({ attentionTypeKeys })} />
          {!value.treatmentIds.length && !value.attentionTypeKeys.length ? <p className="text-[14.5px] text-ink-2">Por ahora no se pide solo: se envía a mano desde la cita o la ficha.</p> : null}
        </>
      )}
    </SettingCard>
  );
}
