"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FilePlus2, History, Pencil, SeparatorHorizontal, Trash2 } from "lucide-react";
import { Button, Field, Input, Select, SidePanel, useConfirm, useToast } from "@/presentation/ui";
import WysiwygEditor, { type WysiwygEditorApi } from "@/presentation/common/WysiwygEditor";
import ConsentRequirements from "./ConsentRequirements";
import { DOCUMENT_TYPE_META, DOCUMENT_VARIABLES, TEXT_DOCUMENT_TYPES, unknownVariables, type DocumentTemplateType } from "@/lib/documents/documentTemplate";

type Item = { id: string; name: string; templateType: DocumentTemplateType; version: number; includeLogo: boolean; body: string | null; ownerDoctorId: string | null };
type Version = { version: number; name: string; createdAt: string; author: string };

const STARTERS: Partial<Record<DocumentTemplateType, string>> = {
  ORDER:
    "<p>Paciente: {{paciente.nombre}} · RUT {{paciente.rut}} · {{paciente.edad}}</p><p>Solicito los siguientes exámenes:</p><ul><li><p></p></li></ul><p>Diagnóstico o motivo:</p><p></p>",
  PRESCRIPTION: "<p>Paciente: {{paciente.nombre}} · RUT {{paciente.rut}} · {{paciente.edad}}</p><p>Diagnóstico: {{consulta.diagnostico}}</p><h3>Medicamentos</h3><p>{{consulta.receta}}</p><h3>Indicaciones</h3><p>{{consulta.indicaciones}}</p>",
  BUDGET:
    "<p>Paciente: {{paciente.nombre}} · RUT {{paciente.rut}}</p><p>Tratamiento: <strong>{{tratamiento.nombre}}</strong></p><p>{{tratamiento.detalle}}</p><p><strong>Total: {{tratamiento.total}}</strong></p><p>Este presupuesto es válido por 30 días desde el {{fecha}}.</p>",
  GENERIC: "<p>En {{sede.nombre}}, a {{fecha}}.</p><p></p>",
  CONSENT:
    "<p>Yo, {{paciente.nombre}}, RUT {{paciente.rut}}, declaro que el equipo de {{sede.nombre}} me explicó el procedimiento, sus objetivos, beneficios, riesgos y alternativas, y que pude hacer preguntas.</p><h3>Procedimiento</h3><p></p><h3>Riesgos y cuidados</h3><ul><li><p></p></li></ul><p>Entiendo que puedo revocar este consentimiento cuando quiera, antes del procedimiento.</p>",
};

/** Tipos que se editan aquí: los documentos de texto y los consentimientos con texto (firma a distancia). */
const EDITABLE: DocumentTemplateType[] = [...TEXT_DOCUMENT_TYPES, "CONSENT"];

const variables = DOCUMENT_VARIABLES.map((v) => ({ key: v.key, label: v.label, example: v.example }));
const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

/**
 * PA07 · Plantillas de documentos con texto (orden de examen, receta, presupuesto y documento libre). El texto se
 * escribe con el editor y los datos automáticos se insertan desde la lista; cada guardado crea una versión.
 */
export default function DocumentTemplatesTab({ role, userId }: { role: string | null; userId: string | null }) {
  const isAdmin = role === "ADMIN";
  const allowedTypes = useMemo(() => EDITABLE.filter((t) => isAdmin || t === "ORDER" || t === "PRESCRIPTION"), [isAdmin]);
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Item | "new" | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<DocumentTemplateType>("ORDER");
  const [includeLogo, setIncludeLogo] = useState(true);
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const editorApi = useRef<WysiwygEditorApi | null>(null);
  const confirm = useConfirm();
  const toast = useToast();

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch("/api/form-templates", { cache: "no-store" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!json?.ok) {
      setItems([]);
      setError(json?.error ?? "No se pudieron cargar las plantillas.");
      return;
    }
    setItems((json.items as Item[]).filter((i) => TEXT_DOCUMENT_TYPES.includes(i.templateType) || (i.templateType === "CONSENT" && Boolean(i.body))));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const unknown = useMemo(() => unknownVariables(body), [body]);
  const canModify = (i: Item) => isAdmin || (i.ownerDoctorId !== null && i.ownerDoctorId === userId);

  const open = (item: Item | "new") => {
    setEditing(item);
    setFormError(null);
    setVersions(null);
    if (item === "new") {
      const first = allowedTypes[0] ?? "ORDER";
      setName("");
      setType(first);
      setIncludeLogo(true);
      setBody(STARTERS[first] ?? "");
    } else {
      setName(item.name);
      setType(item.templateType);
      setIncludeLogo(item.includeLogo);
      setBody(item.body ?? "");
      void fetch(`/api/form-templates/${item.id}/versions`, { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => setVersions(j?.ok ? j.items : []))
        .catch(() => setVersions([]));
    }
  };

  const save = async () => {
    if (!name.trim()) return setFormError("Escribe el nombre de la plantilla.");
    if (unknown.length) return setFormError("Hay datos que no existen en el texto. Bórralos y elígelos desde la lista.");
    setSaving(true);
    setFormError(null);
    try {
      const isNew = editing === "new";
      const res = await fetch(isNew ? "/api/form-templates" : `/api/form-templates/${(editing as Item).id}`, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isNew ? { name, templateType: type, includeLogo, body, fields: [] } : { name, includeLogo, body }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar la plantilla.");
      toast({ message: isNew ? "Plantilla creada." : `Plantilla guardada (versión ${json.item?.version ?? ""}).`, tone: "success" });
      setEditing(null);
      await load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "No se pudo guardar la plantilla.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: Item) => {
    const yes = await confirm({ title: `¿Eliminar «${item.name}»?`, message: "Los documentos ya emitidos con ella se conservan.", confirmLabel: "Eliminar", tone: "danger" });
    if (!yes) return;
    const res = await fetch(`/api/form-templates/${item.id}`, { method: "DELETE" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!json?.ok) toast({ message: json?.error ?? "No se pudo eliminar.", tone: "error" });
    await load();
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ink-3">Órdenes de examen, recetas, presupuestos y documentos libres (se emiten desde la ficha, en Documentos) y consentimientos por procedimiento (se firman por enlace o en tableta).</p>
        <Button size="sm" icon={FilePlus2} onClick={() => open("new")}>
          Nueva plantilla de documento
        </Button>
      </div>
      {error ? <p role="alert" className="mb-3 text-sm text-danger">{error}</p> : null}
      {items === null ? (
        <p className="py-8 text-center text-sm text-ink-3">Cargando plantillas…</p>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-3">Todavía no hay plantillas de documentos.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line text-[11px] uppercase tracking-wider text-ink-3">
              <th className="px-4 py-3 font-medium">Nombre</th>
              <th className="px-4 py-3 font-medium">Tipo</th>
              <th className="px-4 py-3 font-medium">Versión</th>
              <th className="px-4 py-3 font-medium" />
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id} className="border-b border-line/60">
                <td className="px-4 py-3 font-medium text-ink">{i.name}</td>
                <td className="px-4 py-3 text-ink-2">{DOCUMENT_TYPE_META[i.templateType].label}</td>
                <td className="px-4 py-3 text-ink-2">{i.version || 1}</td>
                <td className="px-4 py-3">
                  {canModify(i) ? (
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" icon={Pencil} onClick={() => open(i)}>
                        Editar
                      </Button>
                      <Button size="sm" variant="ghost" icon={Trash2} onClick={() => void remove(i)} aria-label={`Eliminar ${i.name}`} />
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <SidePanel
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Nueva plantilla de documento" : "Editar plantilla"}
        description="Los datos automáticos se completan con la ficha al emitir. Una línea horizontal es un salto de página."
        width={760}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button loading={saving} onClick={() => void save()}>
              Guardar
            </Button>
          </div>
        }
      >
        {editing !== null ? (
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nombre" required>
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Orden de exámenes de sangre" />
              </Field>
              <Field label="Tipo">
                {editing === "new" ? (
                  <Select
                    value={type}
                    ariaLabel="Tipo de documento"
                    onChange={(v) => {
                      const next = v as DocumentTemplateType;
                      if (!unknownVariables(body).length && (body === "" || body === STARTERS[type])) setBody(STARTERS[next] ?? "");
                      setType(next);
                    }}
                    options={allowedTypes.map((t) => ({ value: t, label: DOCUMENT_TYPE_META[t].label }))}
                  />
                ) : (
                  <p className="py-2 text-sm text-ink-2">{DOCUMENT_TYPE_META[type].label}</p>
                )}
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm text-ink-2">
              <input type="checkbox" checked={includeLogo} onChange={(e) => setIncludeLogo(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
              Membrete con el logo de la sede
            </label>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium text-ink-2">Texto del documento</span>
                <Button size="sm" variant="ghost" icon={SeparatorHorizontal} onClick={() => editorApi.current?.insertPageBreak()}>
                  Salto de página
                </Button>
              </div>
              <WysiwygEditor
                key={editing === "new" ? `new-${type}` : editing.id}
                content={body}
                onChange={setBody}
                variables={variables}
                tables
                onReady={(api) => {
                  editorApi.current = api;
                }}
                placeholder="Escribe el documento e inserta los datos automáticos desde la lista de abajo."
              />
              {unknown.length ? (
                <p role="alert" className="mt-2 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
                  Datos que no existen: {unknown.map((k) => `{{${k}}}`).join(", ")}. Bórralos y elígelos desde la lista.
                </p>
              ) : null}
            </div>
            {formError ? (
              <p role="alert" className="text-sm text-danger">
                {formError}
              </p>
            ) : null}
            {editing !== "new" && type === "CONSENT" ? <ConsentRequirements templateId={editing.id} canEdit={isAdmin} /> : null}
            {editing === "new" && type === "CONSENT" ? <p className="text-xs text-ink-3">Después de guardar, ábrela otra vez para elegir en qué tratamientos y tipos de atención se pide.</p> : null}
            {editing !== "new" ? (
              <section aria-label="Versiones" className="rounded-xl border border-line p-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <History className="h-4 w-4 text-ink-3" aria-hidden /> Versiones
                </h3>
                {versions === null ? (
                  <p className="mt-2 text-xs text-ink-3">Cargando…</p>
                ) : versions.length === 0 ? (
                  <p className="mt-2 text-xs text-ink-3">Se guardará la primera versión al guardar.</p>
                ) : (
                  <ul className="mt-2 flex flex-col gap-1 text-xs text-ink-2">
                    {versions.map((v) => (
                      <li key={v.version}>
                        Versión {v.version} · {when(v.createdAt)}
                        {v.author ? ` · ${v.author}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : null}
          </div>
        ) : null}
      </SidePanel>
    </div>
  );
}
