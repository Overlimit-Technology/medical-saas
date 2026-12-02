"use client";

/**
 * Selector de embudo, junto al título de Interesados: una pastilla discreta con el nombre del embudo.
 * Su menú lista los embudos (con cuántos interesados abiertos tiene cada uno), crea uno nuevo ahí
 * mismo (con las etapas estándar o copiando las de otro) y abre la edición de etapas.
 * Seedly lo pone como un desplegable en la barra del tablero; aquí va junto al título para que la
 * barra siga siendo una sola fila.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Check, ChevronDown, Folder, FolderInput, KanbanSquare, Loader2, Plus, Settings2 } from "lucide-react";
import type { LeadPipeline } from "@/domain/leads/entities/Pipeline";
import { cn } from "@/presentation/ui/cn";
import { useDismiss } from "@/presentation/ui/useDismiss";
import { btnClass } from "@/presentation/ui/zs";

type Props = {
  pipelines: LeadPipeline[];
  active: LeadPipeline | null;
  openByPipeline: Record<string, number>;
  onSelect: (id: string) => void;
  onCreate: (name: string, copyFromId: string | null) => Promise<{ ok: boolean; error?: string }>;
  onManage: () => void;
  /** D-182: mover un embudo a una carpeta (vacío la quita). */
  onFolder?: (id: string, folder: string | null) => Promise<{ ok: boolean; error?: string }>;
};

export default function PipelineSwitcher({ pipelines, active, openByPipeline, onSelect, onCreate, onManage, onFolder }: Props) {
  const [folderFor, setFolderFor] = useState<string | null>(null);
  const [folderText, setFolderText] = useState("");
  // Embudos agrupados por carpeta (los sin carpeta, al final).
  const folders = Array.from(new Set(pipelines.map((p) => p.folder?.trim()).filter((f): f is string => Boolean(f)))).sort((a, b) => a.localeCompare(b, "es"));
  const groups: Array<{ folder: string | null; items: LeadPipeline[] }> = [...folders.map((f) => ({ folder: f, items: pipelines.filter((p) => p.folder?.trim() === f) })), { folder: null, items: pipelines.filter((p) => !p.folder?.trim()) }].filter((g) => g.items.length);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setCreating(false);
  }, []);
  useDismiss(open, close, ref);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Cambiar de embudo"
        className={cn(
          "inline-flex h-7 max-w-[240px] items-center gap-1.5 rounded-full border bg-white/80 pl-2.5 pr-2 text-[12.5px] font-medium text-slate-700 outline-none transition-colors duration-200 hover:border-slate-300 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-accent/60",
          open ? "border-slate-300 text-slate-900" : "border-slate-200",
        )}
      >
        <KanbanSquare className="h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={2} />
        <span className="truncate">{active?.name ?? "Embudo"}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-300", open && "rotate-180")} strokeWidth={2.2} />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Embudos"
          className="zs-glass-strong zs-pop-menu absolute left-0 top-9 z-30 w-[290px] rounded-2xl p-1.5"
          style={{ "--ox": "24px" } as CSSProperties}
        >
          {creating ? (
            <NewPipelineForm
              pipelines={pipelines}
              active={active}
              onCancel={() => setCreating(false)}
              onCreate={async (name, copyFromId) => {
                const res = await onCreate(name, copyFromId);
                if (res.ok) close();
                return res;
              }}
            />
          ) : (
            <>
              <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Embudos</p>
              {groups.map((g) => (
                <div key={g.folder ?? "__sin"}>
                  {g.folder ? (
                    <p className="flex items-center gap-1.5 px-2.5 pb-0.5 pt-2 text-[11.5px] font-semibold text-slate-600">
                      <Folder className="h-3.5 w-3.5 text-accent-strong" /> {g.folder}
                    </p>
                  ) : folders.length ? (
                    <p className="px-2.5 pb-0.5 pt-2 text-[11.5px] font-semibold text-slate-400">Sin carpeta</p>
                  ) : null}
              {g.items.map((p, i) => {
                const current = p.id === active?.id;
                if (folderFor === p.id)
                  return (
                    <form
                      key={p.id}
                      className="zs-pop-item flex items-center gap-1.5 rounded-xl px-2.5 py-1.5"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await onFolder?.(p.id, folderText.trim() || null);
                        setFolderFor(null);
                      }}
                    >
                      <FolderInput className="h-4 w-4 shrink-0 text-slate-500" />
                      <input autoFocus value={folderText} onChange={(e) => setFolderText(e.target.value)} maxLength={40} list="zs-pipeline-folders" placeholder={`Carpeta de «${p.name}» (vacío: sin carpeta)`} className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[12.5px] outline-none focus:border-accent" />
                      <datalist id="zs-pipeline-folders">
                        {folders.map((f) => (
                          <option key={f} value={f} />
                        ))}
                      </datalist>
                      <button className="rounded-lg bg-slate-900 px-2 py-1 text-[11.5px] font-semibold text-white">OK</button>
                    </form>
                  );
                return (
                  <div key={p.id} className="group/pipe relative">
                  <button
                    key={p.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={current}
                    onClick={() => {
                      if (!current) onSelect(p.id);
                      close();
                    }}
                    className="zs-pop-item flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left outline-none transition-colors hover:bg-white focus-visible:bg-white"
                    style={{ "--k": i } as CSSProperties}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-medium text-slate-900">{p.name}</span>
                        {p.isDefault ? <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-px text-[10px] font-semibold text-slate-500">Principal</span> : null}
                      </span>
                      <span className="block text-[11.5px] text-slate-500">
                        {openByPipeline[p.id] ?? 0} {(openByPipeline[p.id] ?? 0) === 1 ? "interesado abierto" : "interesados abiertos"}
                      </span>
                    </span>
                    {current ? <Check className="h-4 w-4 shrink-0 text-accent-strong" strokeWidth={2.2} /> : null}
                  </button>
                  {onFolder ? (
                    <button
                      type="button"
                      aria-label={`Mover «${p.name}» a una carpeta`}
                      title="Carpeta"
                      onClick={() => {
                        setFolderFor(p.id);
                        setFolderText(p.folder ?? "");
                      }}
                      className="absolute right-8 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-slate-800 group-hover/pipe:opacity-100"
                    >
                      <FolderInput className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                  </div>
                );
              })}
                </div>
              ))}
              <div className="my-1 h-px bg-slate-200/70" />
              <button
                type="button"
                role="menuitem"
                onClick={() => setCreating(true)}
                className="zs-pop-item flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] text-slate-700 outline-none hover:bg-white focus-visible:bg-white"
                style={{ "--k": pipelines.length } as CSSProperties}
              >
                <Plus className="h-4 w-4 text-slate-400" strokeWidth={2} />
                Nuevo embudo
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  close();
                  onManage();
                }}
                className="zs-pop-item flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] text-slate-700 outline-none hover:bg-white focus-visible:bg-white"
                style={{ "--k": pipelines.length + 1 } as CSSProperties}
              >
                <Settings2 className="h-4 w-4 text-slate-400" strokeWidth={2} />
                Etapas y ajustes de este embudo
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function NewPipelineForm({
  pipelines,
  active,
  onCancel,
  onCreate,
}: {
  pipelines: LeadPipeline[];
  active: LeadPipeline | null;
  onCancel: () => void;
  onCreate: (name: string, copyFromId: string | null) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState<string>(active?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    const res = await onCreate(name.trim(), copyFrom || null);
    if (!res.ok) {
      setError(res.error ?? "No se pudo crear el embudo.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="zs-in flex flex-col gap-2.5 p-2">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Nuevo embudo</p>
      <label className="flex flex-col gap-1 text-[12px] font-medium text-slate-600">
        Nombre
        <input
          ref={inputRef}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          placeholder="Ej.: Implantes, Estética, Convenios"
          className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-slate-900 outline-none transition focus:border-accent focus:ring-[3px] focus:ring-accent/20"
        />
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-medium text-slate-600">
        Etapas
        <select
          value={copyFrom}
          onChange={(e) => setCopyFrom(e.target.value)}
          className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-[13px] text-slate-900 outline-none focus:border-accent focus:ring-[3px] focus:ring-accent/20"
        >
          {pipelines.map((p) => (
            <option key={p.id} value={p.id}>
              Copiar las de «{p.name}»
            </option>
          ))}
          <option value="">Las estándar (Nuevo, Contactado, …, Ganado, Perdido)</option>
        </select>
      </label>
      {error ? (
        <p role="alert" className="text-[12px] text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2 pt-0.5">
        <button type="button" onClick={onCancel} className={btnClass("quiet", "sm", "!h-8")}>
          Volver
        </button>
        <button type="submit" disabled={!name.trim() || busy} className={btnClass("primary", "sm", "!h-8")}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} /> : null}
          Crear embudo
        </button>
      </div>
    </form>
  );
}
