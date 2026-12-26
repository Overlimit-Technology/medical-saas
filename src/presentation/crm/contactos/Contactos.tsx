"use client";

/**
 * Contactos del CRM: interesados y pacientes en un solo directorio de contactabilidad.
 * Arriba, el ciclo de vida como una franja que también filtra; a la izquierda, las listas (las del CRM
 * y las guardadas por la sede); al centro, la tabla. Al seleccionar aparece una barra para etiquetar,
 * exportar o llamar en cola. El detalle se abre al costado.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { AlertTriangle, ArrowDownUp, Download, ListPlus, PhoneCall, Search, SlidersHorizontal, Trash2, Upload, X } from "lucide-react";
import {
  activeFilterCount,
  LIFECYCLE_DOT,
  LIFECYCLE_HINT,
  LIFECYCLE_LABEL,
  LIFECYCLE_ORDER,
  normalizePhone,
  SEX_LABEL,
  type ConsentFilter,
  type ContactDTO,
  type ContactFilters,
  type ContactKind,
  type Lifecycle,
  type SexCode,
} from "@/lib/crm/contacts";
import { ENGAGEMENT_TIER_LABEL, type EngagementTier } from "@/lib/crm/engagement";
import { useConfirm } from "@/presentation/common/dialogs";
import { cn } from "@/presentation/ui/cn";
import { MoreMenu } from "@/presentation/ui/MoreMenu";
import { useLiquidBox } from "@/presentation/ui/motion";
import { Odometer } from "@/presentation/ui/Odometer";
import { useDismiss } from "@/presentation/ui/useDismiss";
import { btnClass, Skel } from "@/presentation/ui/zs";
import CallQueue from "./CallQueue";
import ContactDrawer from "./ContactDrawer";
import ContactsTable from "./ContactsTable";
import ImportContacts from "./ImportContacts";
import { ColumnsMenu, FieldsManager, TrashPanel, useColumnPrefs, type FieldDef } from "./extras";
import { TagPicker } from "./parts";
import { channelLabel, useContacts, type ContactSort } from "./useContacts";

const SORTS: Array<{ id: ContactSort; label: string }> = [
  { id: "recent", label: "Contacto más reciente" },
  { id: "score", label: "Mayor interacción" },
  { id: "created", label: "Llegaron hace menos" },
  { id: "name", label: "Nombre" },
];

const TIERS: EngagementTier[] = ["caliente", "tibia", "fresca", "fria"];

export default function Contactos() {
  const { state, actions } = useContacts();
  const [queue, setQueue] = useState<ContactDTO[] | null>(null);
  const [importing, setImporting] = useState(false);
  // D-181: campos personalizados, papelera y columnas.
  const [fieldDefs, setFieldDefs] = useState<FieldDef[]>([]);
  const [managing, setManaging] = useState(false);
  const [trash, setTrash] = useState(false);
  const [columns, setColumns] = useColumnPrefs();
  useEffect(() => {
    fetch("/api/crm/contacts/fields", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; items?: FieldDef[] }) => j.ok && j.items && setFieldDefs(j.items))
      .catch(() => null);
  }, []);
  const searchRef = useRef<HTMLInputElement>(null);
  const { filtered, selected, data } = state;
  const canPatients = data?.canPatients ?? false;
  const selectedRows = useMemo(() => filtered.filter((c) => selected.has(c.key)), [filtered, selected]);

  // "/" lleva al buscador.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const totals = useMemo(() => {
    const c = state.contacts;
    return {
      all: c.length,
      leads: c.filter((x) => x.kind === "lead").length,
      patients: c.filter((x) => x.kind === "patient").length,
      consent: c.filter((x) => x.consent === true).length,
    };
  }, [state.contacts]);

  const startQueue = (rows: ContactDTO[]) => {
    const withPhone = rows.filter((c) => normalizePhone(c.phone) && (c.kind === "lead" || canPatients));
    if (withPhone.length) setQueue(withPhone.slice(0, 200));
  };

  if (!state.loaded) return state.error ? <LoadError onRetry={() => void actions.load()} /> : <ContactsSkeleton />;

  const callable = (selectedRows.length ? selectedRows : filtered).filter((c) => normalizePhone(c.phone)).length;

  return (
    <div className="-mb-12 flex h-[calc(100dvh-112px)] min-h-[600px] flex-col gap-4 lg:h-[calc(100dvh-100px)]">
      {/* Encabezado */}
      <header className="zs-in flex shrink-0 flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="min-w-0">
          <h1 className="font-display text-[30px] font-bold leading-tight tracking-[-1px] text-slate-900 max-sm:text-[26px]">Contactos</h1>
          <p className="mt-1 text-[15px] text-slate-500">
            <b className="font-semibold text-slate-800">
              <Odometer value={totals.all} />
            </b>{" "}
            contactos · {totals.leads} interesados
            {canPatients ? ` · ${totals.patients} pacientes` : ""} · <b className="font-semibold text-slate-800">{totals.consent}</b> aceptan recibir mensajes
            {data?.truncated ? " · mostrando los 5.000 más recientes de cada tipo" : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="max-sm:hidden">
            <ColumnsMenu prefs={columns} onChange={setColumns} />
          </span>
          <MoreMenu
            label="Más"
            items={[
              { label: "Traer desde un Excel", description: "Sube una lista de personas", icon: Upload, onClick: () => setImporting(true) },
              ...(filtered.length ? [{ label: "Descargar en Excel", description: `Las ${filtered.length.toLocaleString("es-CL")} personas de esta lista`, icon: Download, onClick: () => void actions.exportCsv(filtered, state.currentList.name) }] : []),
              { label: "Datos propios", description: "Agrega datos a la ficha, como comuna o seguro", icon: SlidersHorizontal, onClick: () => setManaging(true) },
              { label: "Papelera", description: "Recupera contactos eliminados", icon: Trash2, onClick: () => setTrash(true) },
            ]}
          />
          <button
            type="button"
            onClick={() => startQueue(selectedRows.length ? selectedRows : filtered)}
            disabled={!callable}
            title={callable ? `Llamar a ${callable} ${callable === 1 ? "persona" : "personas"}, una tras otra` : "Nadie en esta lista tiene teléfono"}
            className={btnClass("primary", "sm", "!h-9")}
          >
            <PhoneCall className="h-4 w-4" strokeWidth={1.9} /> Llamar a la lista
            {callable ? <span className="rounded-full bg-[#0d1b2a]/10 px-1.5 text-xs tabular-nums">{Math.min(callable, 200)}</span> : null}
          </button>
        </div>
      </header>

      {/* Ciclo de vida: también filtra */}
      <LifecycleStrip
        counts={state.lifecycleCounts}
        active={state.filters.lifecycle ?? []}
        onToggle={(l) =>
          actions.setFilters((f) => {
            const cur = f.lifecycle ?? [];
            return { ...f, lifecycle: cur.length === 1 && cur[0] === l ? [] : [l] };
          })
        }
      />

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[214px_minmax(0,1fr)]">
        <ListsRail state={state} actions={actions} />

        <section className="flex min-h-0 flex-col gap-3">
          <Toolbar
            filters={state.filters}
            onFilters={actions.setFilters}
            sort={state.sort}
            onSort={actions.setSort}
            canPatients={canPatients}
            tags={data?.tags ?? []}
            channels={data?.channels ?? []}
            cities={data?.cities ?? []}
            shown={filtered.length}
            total={state.contacts.length}
            searchRef={searchRef}
          />

          <div className="relative min-h-0 flex-1 overflow-hidden rounded-[18px] border border-slate-200/70 bg-white">
            <ContactsTable
              rows={filtered}
              columns={columns}
              selected={selected}
              now={state.now}
              canPatients={canPatients}
              onToggle={actions.toggleSelected}
              onToggleAll={actions.selectAll}
              onOpen={actions.setOpenKey}
              onConsent={actions.setConsent}
              empty={
                state.contacts.length ? (
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-slate-800">Nadie cumple estos filtros.</p>
                    <button type="button" onClick={() => actions.selectList("todos")} className="text-sm font-medium text-accent-strong hover:underline">
                      Ver todos los contactos
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-slate-800">Todavía no hay contactos.</p>
                    <p className="text-sm text-slate-500">Llegan solos desde Interesados y Pacientes, o puedes traerlos desde un Excel.</p>
                    <button type="button" onClick={() => setImporting(true)} className={btnClass("quiet", "sm")}>
                      <Upload className="h-4 w-4" strokeWidth={1.9} /> Traer desde un Excel
                    </button>
                  </div>
                )
              }
            />

            {/* Barra de acciones en lote: sube desde abajo al seleccionar. */}
            {selectedRows.length ? (
              <div className="zs-bulk-in absolute inset-x-3 bottom-3 z-20 flex flex-wrap items-center gap-1 rounded-2xl bg-[#0d1b2a] px-3 py-2 text-white shadow-[0_18px_40px_-18px_rgba(13,27,42,.8)]">
                <span className="mr-1 text-sm font-medium">
                  <b className="tabular-nums">{selectedRows.length}</b> {selectedRows.length === 1 ? "seleccionado" : "seleccionados"}
                </span>
                <div className="flex flex-wrap items-center gap-0.5 [&_button]:text-white/85 [&_button:hover]:bg-white/10 [&_button:hover]:text-white">
                  <TagPicker allTags={data?.tags ?? []} label="Etiquetar" onPick={(t) => actions.changeTags(selectedRows.map((c) => c.key), [t], [])} />
                  <TagPicker
                    mode="remove"
                    allTags={Array.from(new Set(selectedRows.flatMap((c) => c.tags))).sort((a, b) => a.localeCompare(b))}
                    label="Quitar etiqueta"
                    onPick={(t) => actions.changeTags(selectedRows.map((c) => c.key), [], [t])}
                  />
                  <button type="button" onClick={() => void actions.exportCsv(selectedRows, `${selectedRows.length} seleccionados`)} className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium">
                    <Download className="h-3.5 w-3.5" strokeWidth={2} /> Exportar
                  </button>
                  <button type="button" onClick={() => startQueue(selectedRows)} className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium">
                    <PhoneCall className="h-3.5 w-3.5" strokeWidth={2} /> Llamar
                  </button>
                </div>
                <button type="button" onClick={actions.clearSelection} aria-label="Quitar la selección" className="ml-auto grid h-8 w-8 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white">
                  <X className="h-4 w-4" strokeWidth={2} />
                </button>
              </div>
            ) : null}

            {state.open ? (
              <ContactDrawer
                contact={state.open}
                byKey={state.byKey}
                allTags={data?.tags ?? []}
                canPatients={canPatients}
                now={state.now}
                onClose={() => actions.setOpenKey(null)}
                onConsent={actions.setConsent}
                onChannel={actions.setChannel}
                fieldDefs={fieldDefs}
                onReload={() => void actions.load()}
                onManageFields={() => setManaging(true)}
                onTags={actions.changeTags}
                onOpen={actions.setOpenKey}
                onCall={(key) => {
                  const c = state.byKey.get(key);
                  if (c) startQueue([c]);
                }}
              />
            ) : null}
          </div>
        </section>
      </div>

      {queue ? (
        <CallQueue
          queue={queue}
          now={state.now}
          onLog={actions.logCall}
          onClose={() => {
            setQueue(null);
            void actions.load();
          }}
        />
      ) : null}

      {importing ? <ImportContacts onImport={actions.importRows} onClose={() => setImporting(false)} /> : null}
      <FieldsManager open={managing} defs={fieldDefs} onClose={() => setManaging(false)} onSaved={setFieldDefs} />
      <TrashPanel open={trash} onClose={() => setTrash(false)} onChanged={() => void actions.load()} />
    </div>
  );
}

/** Franja del ciclo de vida: cada etapa con su cifra y una línea que mide cuántos hay. Un clic filtra. */
function LifecycleStrip({ counts, active, onToggle }: { counts: Record<Lifecycle, number>; active: Lifecycle[]; onToggle: (l: Lifecycle) => void }) {
  const max = Math.max(1, ...LIFECYCLE_ORDER.map((l) => counts[l]));
  return (
    <div role="group" aria-label="En qué va" className="zs-in flex shrink-0 gap-1.5 overflow-x-auto [scrollbar-width:none] sm:grid sm:grid-cols-5 [&::-webkit-scrollbar]:hidden" style={{ animationDelay: "60ms" }}>
      {LIFECYCLE_ORDER.map((l, i) => {
        const on = active.includes(l);
        return (
          <button
            key={l}
            type="button"
            aria-pressed={on}
            title={LIFECYCLE_HINT[l]}
            onClick={() => onToggle(l)}
            className={cn(
              "group relative flex flex-col gap-1.5 rounded-2xl border px-3.5 pb-2.5 pt-2 text-left max-sm:min-w-[164px] outline-none transition-[border-color,background-color,box-shadow] duration-300 focus-visible:ring-2 focus-visible:ring-accent/60",
              on ? "border-slate-300 bg-white shadow-[0_8px_20px_-16px_rgba(13,27,42,.5)]" : "border-slate-200/70 bg-white/60 hover:border-slate-300 hover:bg-white",
              active.length > 0 && !on && "opacity-60 hover:opacity-100",
            )}
          >
            <span className="flex items-baseline justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[13px] text-slate-600">
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: LIFECYCLE_DOT[l] }} aria-hidden="true" />
                {LIFECYCLE_LABEL[l]}
              </span>
              <span className="font-display text-[18px] font-bold tabular-nums text-slate-900">
                <Odometer value={counts[l]} />
              </span>
            </span>
            <span className="relative h-[3px] overflow-hidden rounded-full bg-slate-100">
              <span
                className="zs-bar-grow absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 [transition-timing-function:cubic-bezier(.22,1,.36,1)]"
                style={{ width: `${(counts[l] / max) * 100}%`, backgroundColor: LIFECYCLE_DOT[l], animationDelay: `${120 + i * 70}ms` }}
              />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function ListsRail({ state, actions }: { state: ReturnType<typeof useContacts>["state"]; actions: ReturnType<typeof useContacts>["actions"] }) {
  const confirmDialog = useConfirm();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const builtins = state.lists.filter((l) => l.builtin);
  const saved = state.lists.filter((l) => !l.builtin);
  const canUpdate = !state.currentList.builtin && state.currentList.mine;

  const item = (l: (typeof state.lists)[number], i: number) => {
    const on = l.id === state.listId;
    return (
      <div key={l.id} className="group/list relative" style={{ "--k": i } as CSSProperties}>
        <button
          type="button"
          onClick={() => actions.selectList(l.id)}
          aria-current={on ? "true" : undefined}
          title={"hint" in l && l.hint ? l.hint : undefined}
          className={cn(
            "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-left text-sm outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-accent/60",
            on ? "bg-white font-semibold text-slate-900 shadow-[0_1px_3px_rgba(13,27,42,.1)]" : "text-slate-600 hover:bg-white/70 hover:text-slate-900",
          )}
        >
          <span className="truncate">{l.name}</span>
          <span className={cn("shrink-0 text-xs tabular-nums", on ? "text-slate-500" : "text-slate-400", !l.builtin && "group-hover/list:opacity-0")}>{state.listCounts[l.id] ?? 0}</span>
        </button>
        {!l.builtin ? (
          <button
            type="button"
            onClick={async () => {
              if (await confirmDialog({ title: `Eliminar la lista «${l.name}»`, message: "Se borra la lista, no los contactos.", confirmLabel: "Eliminar", tone: "danger" })) void actions.deleteList(l.id);
            }}
            aria-label={`Eliminar la lista ${l.name}`}
            className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-slate-400 opacity-0 transition-opacity hover:bg-danger-soft hover:text-danger focus-visible:opacity-100 group-hover/list:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        ) : null}
      </div>
    );
  };

  return (
    <nav aria-label="Listas" className="zs-in hidden min-h-0 flex-col gap-1 overflow-y-auto lg:flex" style={{ animationDelay: "90ms" }}>
      <p className="px-3 pb-1 text-sm font-semibold text-slate-800">Listas</p>
      {builtins.map(item)}
      <p className="mt-3 px-3 pb-1 text-sm font-semibold text-slate-800">De la sede</p>
      {saved.length ? saved.map((l, i) => item(l, builtins.length + i)) : <p className="px-3 text-[13px] text-slate-500">Elige filtros y guárdalos con un nombre para volver a verlos.</p>}

      {state.dirty ? (
        naming ? (
          <form
            className="zs-pop-item mt-2 flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-white p-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              if (await actions.saveList(name.trim())) {
                setNaming(false);
                setName("");
              }
            }}
          >
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Nombre de la lista" className="h-8 rounded-lg border border-slate-200 px-2 text-[13px] outline-none focus:border-accent" />
            <div className="flex justify-end gap-1">
              <button type="button" onClick={() => setNaming(false)} className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:text-slate-900">
                Cancelar
              </button>
              <button type="submit" disabled={!name.trim()} className="rounded-lg bg-accent px-2.5 py-1 text-xs font-semibold text-on-accent disabled:opacity-50">
                Guardar
              </button>
            </div>
          </form>
        ) : (
          <div className="zs-pop-item mt-2 flex flex-col gap-1">
            <button type="button" onClick={() => setNaming(true)} className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[13px] font-medium text-accent-strong hover:bg-white">
              <ListPlus className="h-3.5 w-3.5" strokeWidth={2} /> Guardar como lista
            </button>
            {canUpdate ? (
              <button type="button" onClick={() => void actions.updateList(state.currentList.id)} className="rounded-xl px-3 py-1.5 text-left text-[13px] text-slate-600 hover:bg-white">
                Actualizar «{state.currentList.name}»
              </button>
            ) : null}
          </div>
        )
      ) : null}
    </nav>
  );
}

function Toolbar({
  filters,
  onFilters,
  sort,
  onSort,
  canPatients,
  tags,
  channels,
  cities,
  shown,
  total,
  searchRef,
}: {
  filters: ContactFilters;
  onFilters: (fn: (f: ContactFilters) => ContactFilters) => void;
  sort: ContactSort;
  onSort: (s: ContactSort) => void;
  canPatients: boolean;
  tags: string[];
  channels: string[];
  cities: string[];
  shown: number;
  total: number;
  searchRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), ref);
  const set = <K extends keyof ContactFilters>(k: K, v: ContactFilters[K]) => onFilters((f) => ({ ...f, [k]: v }));
  const count = activeFilterCount({ ...filters, kind: undefined, lifecycle: undefined });
  const kinds: Array<{ id: ContactKind | ""; label: string }> = [
    { id: "", label: "Todos" },
    { id: "lead", label: "Interesados" },
    { id: "patient", label: "Pacientes" },
  ];

  // Pastilla del tipo: se desliza a la opción elegida.
  const segRef = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<{ left: number; width: number } | null>(null);
  const kind = filters.kind ?? "";
  useEffect(() => {
    const el = segRef.current?.querySelector<HTMLElement>(`[data-kind="${kind}"]`);
    setMeasured(el ? { left: el.offsetLeft, width: el.offsetWidth } : null);
  }, [kind, canPatients]);
  const pill = useLiquidBox(measured, true);

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2.5">
      <label className="flex h-9 w-full items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 transition focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/15 sm:w-[230px]">
        <Search className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.9} />
        <input
          ref={searchRef}
          value={filters.q ?? ""}
          onChange={(e) => set("q", e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && set("q", "")}
          placeholder="Buscar nombre, teléfono o etiqueta"
          aria-label="Buscar contactos"
          className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
        />
        {filters.q ? (
          <button type="button" onClick={() => set("q", "")} aria-label="Borrar búsqueda" className="grid h-5 w-5 place-items-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-900">
            <X className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        ) : (
          <kbd className="hidden rounded-md border border-slate-200 px-1.5 font-sans text-[11px] font-medium text-slate-400 lg:inline">/</kbd>
        )}
      </label>

      {canPatients ? (
        <div ref={segRef} role="group" aria-label="Tipo de contacto" className="relative flex items-center gap-0.5">
          {pill ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 z-0 rounded-lg bg-white shadow-[0_1px_3px_rgba(13,27,42,.12)] transition-[left,width] duration-[260ms] [transition-timing-function:cubic-bezier(.22,1,.36,1)]"
              style={{ left: pill.left, width: pill.width }}
            />
          ) : null}
          {kinds.map((k) => (
            <button
              key={k.id || "all"}
              type="button"
              data-kind={k.id}
              aria-pressed={kind === k.id}
              onClick={() => set("kind", k.id)}
              className={cn("relative z-[1] h-8 rounded-lg px-2.5 text-sm transition-colors duration-200", kind === k.id ? "font-semibold text-slate-900" : "text-slate-500 hover:text-slate-900")}
            >
              {k.label}
            </button>
          ))}
        </div>
      ) : null}

      {shown !== total ? <span className="zs-pop-item text-[13px] text-slate-500">{shown} de {total}</span> : null}

      <div className="ml-auto flex items-center gap-1">
        <label className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm text-slate-500 transition-colors hover:bg-white hover:text-slate-900">
          <ArrowDownUp className="h-4 w-4 shrink-0" strokeWidth={1.9} />
          <select value={sort} onChange={(e) => onSort(e.target.value as ContactSort)} aria-label="Ordenar" className="cursor-pointer bg-transparent text-sm font-medium outline-none">
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>

        <div ref={ref} className="relative">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-haspopup="dialog"
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm font-medium outline-none transition-colors hover:bg-white hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-accent/60",
              count ? "text-slate-900" : "text-slate-500",
            )}
          >
            <SlidersHorizontal className="h-4 w-4" strokeWidth={1.9} />
            Filtros
            {count ? <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[11px] font-semibold text-on-accent">{count}</span> : null}
          </button>
          {open ? (
            <div role="dialog" aria-label="Filtros" className="zs-glass-strong zs-pop-menu absolute right-0 top-[calc(100%+6px)] z-40 max-h-[min(76vh,640px)] w-[min(320px,calc(100vw-32px))] overflow-y-auto rounded-[18px] p-3.5" style={{ "--ox": "100%" } as CSSProperties}>
              <div className="grid gap-3 text-[13px]">
                <div>
                  <p className="mb-1.5 font-medium text-slate-600">Interacción</p>
                  <div className="flex flex-wrap gap-1">
                    {TIERS.map((t) => {
                      const on = (filters.tiers ?? []).includes(t);
                      return (
                        <button
                          key={t}
                          type="button"
                          aria-pressed={on}
                          onClick={() => set("tiers", on ? (filters.tiers ?? []).filter((x) => x !== t) : [...(filters.tiers ?? []), t])}
                          className={cn("rounded-full border px-2.5 py-1 transition-colors", on ? "border-accent bg-accent-mist text-accent-strong" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300")}
                        >
                          {ENGAGEMENT_TIER_LABEL[t]}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <Field label="Acepta recibir mensajes">
                  <select value={filters.consent ?? ""} onChange={(e) => set("consent", e.target.value as ConsentFilter)} className={selectClass}>
                    <option value="">Da lo mismo</option>
                    <option value="yes">Sí</option>
                    <option value="no">No</option>
                    <option value="unknown">Sin respuesta</option>
                  </select>
                </Field>
                <Field label="Etiqueta">
                  <select value={filters.tags?.[0] ?? ""} onChange={(e) => set("tags", e.target.value ? [e.target.value] : [])} className={selectClass}>
                    <option value="">Cualquiera</option>
                    {tags.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Origen">
                  <select value={filters.channel ?? ""} onChange={(e) => set("channel", e.target.value)} className={selectClass}>
                    <option value="">Cualquiera</option>
                    {channels.map((c) => (
                      <option key={c} value={c}>
                        {channelLabel(c)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Sin contacto hace">
                  <select value={filters.idleDays ?? ""} onChange={(e) => set("idleDays", e.target.value ? Number(e.target.value) : null)} className={selectClass}>
                    <option value="">Da lo mismo</option>
                    {[7, 14, 30, 60, 90, 180].map((d) => (
                      <option key={d} value={d}>
                        {d} días o más
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Llegaron en">
                  <select value={filters.createdWithinDays ?? ""} onChange={(e) => set("createdWithinDays", e.target.value ? Number(e.target.value) : null)} className={selectClass}>
                    <option value="">Cualquier fecha</option>
                    {[7, 30, 90, 365].map((d) => (
                      <option key={d} value={d}>
                        Los últimos {d} días
                      </option>
                    ))}
                  </select>
                </Field>
                <label className="flex items-center gap-2 text-slate-600">
                  <input type="checkbox" checked={Boolean(filters.duplicates)} onChange={(e) => set("duplicates", e.target.checked)} className="h-4 w-4 rounded accent-[rgb(var(--rd-accent-strong))]" />
                  Solo posibles duplicados
                </label>
                <label className="flex items-center gap-2 text-slate-600">
                  <input type="checkbox" checked={Boolean(filters.hasPhone)} onChange={(e) => set("hasPhone", e.target.checked)} className="h-4 w-4 rounded accent-[rgb(var(--rd-accent-strong))]" />
                  Solo con teléfono
                </label>
                {canPatients ? <PatientSegmentFilters filters={filters} set={set} cities={cities} /> : null}
                {count ? (
                  <button
                    type="button"
                    onClick={() => onFilters((f) => ({ q: f.q, kind: f.kind, lifecycle: f.lifecycle }))}
                    className="justify-self-start text-[13px] font-medium text-accent-strong hover:underline"
                  >
                    Quitar estos filtros
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const clp = (n: number) => `$${n.toLocaleString("es-CL")}`;
const toAge = (v: string) => (v === "" ? null : Math.max(0, Math.min(120, Math.round(Number(v)) || 0)));

/** Segmentación de pacientes (D-211): solo datos administrativos, nunca clínicos. Deja fuera a los interesados. */
function PatientSegmentFilters({
  filters,
  set,
  cities,
}: {
  filters: ContactFilters;
  set: <K extends keyof ContactFilters>(k: K, v: ContactFilters[K]) => void;
  cities: string[];
}) {
  return (
    <div className="grid gap-3 border-t border-slate-200/80 pt-3">
      <div>
        <p className="font-semibold text-slate-800">Pacientes</p>
        <p className="text-xs text-slate-500">Al usar estos filtros solo se muestran pacientes.</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Edad desde">
          <input type="number" inputMode="numeric" min={0} max={120} value={filters.ageMin ?? ""} onChange={(e) => set("ageMin", toAge(e.target.value))} className={selectClass} placeholder="0" />
        </Field>
        <Field label="hasta">
          <input type="number" inputMode="numeric" min={0} max={120} value={filters.ageMax ?? ""} onChange={(e) => set("ageMax", toAge(e.target.value))} className={selectClass} placeholder="120" />
        </Field>
      </div>
      <Field label="Sexo">
        <select value={filters.sex ?? ""} onChange={(e) => set("sex", e.target.value as SexCode | "")} className={selectClass}>
          <option value="">Da lo mismo</option>
          {(Object.keys(SEX_LABEL) as SexCode[]).map((k) => (
            <option key={k} value={k}>
              {SEX_LABEL[k]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Comuna">
        <select value={filters.city ?? ""} onChange={(e) => set("city", e.target.value)} className={selectClass} disabled={cities.length === 0}>
          <option value="">{cities.length ? "Cualquiera" : "Sin comunas registradas"}</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Cumpleaños">
        <select value={filters.birthdayMonth ?? ""} onChange={(e) => set("birthdayMonth", e.target.value === "" ? null : Number(e.target.value))} className={selectClass}>
          <option value="">Da lo mismo</option>
          <option value="0">Este mes (se actualiza solo)</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Atenciones en 2 años">
        <select value={filters.minVisits ?? ""} onChange={(e) => set("minVisits", e.target.value ? Number(e.target.value) : null)} className={selectClass}>
          <option value="">Da lo mismo</option>
          {[1, 2, 3, 5, 10].map((n) => (
            <option key={n} value={n}>
              {n} o más
            </option>
          ))}
        </select>
      </Field>
      <Field label="Inasistencias en 12 meses">
        <select value={filters.minNoShows ?? ""} onChange={(e) => set("minNoShows", e.target.value ? Number(e.target.value) : null)} className={selectClass}>
          <option value="">Da lo mismo</option>
          {[1, 2, 3].map((n) => (
            <option key={n} value={n}>
              {n} o más
            </option>
          ))}
        </select>
      </Field>
      <Field label="Pagado en 12 meses">
        <select value={filters.minPaid ?? ""} onChange={(e) => set("minPaid", e.target.value ? Number(e.target.value) : null)} className={selectClass}>
          <option value="">Da lo mismo</option>
          {[50_000, 100_000, 300_000, 500_000, 1_000_000].map((n) => (
            <option key={n} value={n}>
              {clp(n)} o más
            </option>
          ))}
        </select>
      </Field>
      <Field label="Próxima cita">
        <select value={filters.upcoming ?? ""} onChange={(e) => set("upcoming", e.target.value as "" | "yes" | "no")} className={selectClass}>
          <option value="">Da lo mismo</option>
          <option value="yes">Tiene hora agendada</option>
          <option value="no">No tiene hora agendada</option>
        </select>
      </Field>
    </div>
  );
}

const selectClass = "h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[13px] text-slate-800 outline-none focus:border-accent";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}

function ContactsSkeleton() {
  return (
    <div className="zs-skel-wrap flex h-[calc(100dvh-112px)] min-h-[600px] flex-col gap-4 lg:h-[calc(100dvh-100px)]" aria-busy="true" aria-label="Cargando contactos">
      <div className="space-y-2">
        <Skel className="h-7 w-40" />
        <Skel className="h-4 w-80" />
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skel key={i} className="h-[58px] rounded-2xl" />
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[214px_minmax(0,1fr)]">
        <div className="hidden flex-col gap-2 lg:flex">
          {Array.from({ length: 7 }, (_, i) => (
            <Skel key={i} className="h-7 rounded-xl" />
          ))}
        </div>
        <div className="flex flex-col gap-3">
          <Skel className="h-9 w-full rounded-xl" />
          <Skel className="min-h-0 flex-1 rounded-[18px]" />
        </div>
      </div>
    </div>
  );
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[18px] border border-slate-200/70 bg-white px-6 py-14 text-center">
      <AlertTriangle className="h-7 w-7 text-warning" strokeWidth={1.8} />
      <b className="font-display text-[16px] text-slate-900">No pudimos cargar los contactos</b>
      <p className="max-w-sm text-sm text-slate-500">Están bien guardados; puede ser la conexión.</p>
      <button type="button" onClick={onRetry} className={btnClass("quiet", "sm")}>
        Reintentar
      </button>
    </div>
  );
}
