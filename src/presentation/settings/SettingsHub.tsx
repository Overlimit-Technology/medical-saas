"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertCircle, ArrowRight, ChevronLeft, ChevronRight, Clock3, Pin, RotateCcw, Search, X } from "lucide-react";
import { EmptyState, IconBox, zs } from "@/presentation/ui/zs";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

export type SettingTone = "on" | "off" | "warn" | "info";

export type SettingItem = {
  id: string;
  group: string;
  title: string;
  /** Una frase corta: qué se hace ahí. */
  description: string;
  href: string;
  icon: LucideIcon;
  /** Palabras extra para el buscador (sinónimos). */
  keywords?: string;
  /** Estado corto a la derecha: "Activa", "4 boxes", "2 por aprobar". */
  status?: { label: string; tone: SettingTone } | null;
  /** Muestra de color (por ejemplo, el color de la clínica). */
  swatch?: string | null;
};

const MAX_SUGGESTED = 6;
const MAX_RECENT = 4;

// ---------------------------------------------------------------------------
// Preferencias de cada persona en este navegador: accesos fijados, uso y recientes.
// ---------------------------------------------------------------------------

type Prefs = {
  /** null = todavía no los ordena a mano: se sugieren según el uso y los predeterminados. */
  pins: string[] | null;
  usage: Record<string, number>;
  recent: string[];
};

const EMPTY_PREFS: Prefs = { pins: null, usage: {}, recent: [] };

function readPrefs(key: string): Prefs {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return EMPTY_PREFS;
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      pins: Array.isArray(p.pins) ? p.pins.filter((x): x is string => typeof x === "string") : null,
      usage: p.usage && typeof p.usage === "object" ? (p.usage as Record<string, number>) : {},
      recent: Array.isArray(p.recent) ? p.recent.filter((x): x is string => typeof x === "string") : [],
    };
  } catch {
    return EMPTY_PREFS;
  }
}

function usePrefs(key: string) {
  const [prefs, setPrefs] = useState<Prefs>(EMPTY_PREFS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setPrefs(readPrefs(key));
    setReady(true);
  }, [key]);

  const update = useCallback(
    (fn: (p: Prefs) => Prefs) =>
      setPrefs((prev) => {
        const next = fn(prev);
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* sin espacio o modo privado: vale solo por esta visita */
        }
        return next;
      }),
    [key]
  );

  return { prefs, ready, update };
}

// ---------------------------------------------------------------------------
// Búsqueda
// ---------------------------------------------------------------------------

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/** Menor es mejor; -1 si no coincide. Primero lo que empieza igual, después título, después el resto. */
function rank(item: SettingItem, q: string): number {
  const title = normalize(item.title);
  if (title.startsWith(q)) return 0;
  if (title.includes(q)) return 1;
  const hay = normalize(`${item.title} ${item.description} ${item.keywords ?? ""} ${item.group}`);
  const words = q.split(/\s+/).filter(Boolean);
  if (words.every((w) => hay.includes(w))) return 2;
  return -1;
}

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------

const TONE: Record<SettingTone, string> = {
  on: "bg-accent-soft text-accent-strong",
  off: "bg-slate-100 text-slate-500",
  warn: "bg-[#fdf1dc] text-[#8a5a0b]",
  info: "text-slate-500",
};

function StatusPill({ status, swatch, compact = false }: { status?: SettingItem["status"]; swatch?: string | null; compact?: boolean }) {
  if (!status && !swatch) return null;
  // En los mosaicos solo se muestra lo que pide atención o un conteo; el "encendido/apagado" va con un punto.
  if (compact && status && (status.tone === "on" || status.tone === "off")) {
    return (
      <span className="flex shrink-0 items-center gap-2" title={status.label}>
        {swatch ? <span className="h-3.5 w-3.5 rounded-full ring-2 ring-white" style={{ backgroundColor: swatch }} aria-hidden="true" /> : null}
        <span className={cx("h-2.5 w-2.5 rounded-full ring-2 ring-white", status.tone === "on" ? "bg-accent" : "bg-slate-300")} aria-label={status.label} role="img" />
      </span>
    );
  }
  return (
    <span className="flex shrink-0 items-center gap-2">
      {swatch ? <span className="h-3.5 w-3.5 rounded-full ring-2 ring-white" style={{ backgroundColor: swatch }} aria-hidden="true" /> : null}
      {status ? (
        <span
          className={cx(
            "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full text-[12px] font-medium tabular-nums",
            status.tone === "info" ? "" : "px-2.5 py-0.5",
            TONE[status.tone]
          )}
        >
          {status.tone === "on" ? <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" /> : null}
          {status.label}
        </span>
      ) : null}
    </span>
  );
}

function PinButton({ pinned, onToggle, title }: { pinned: boolean; onToggle: () => void; title: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={pinned}
      aria-label={pinned ? `Quitar ${title} de tus accesos` : `Fijar ${title} en tus accesos`}
      title={pinned ? "Quitar de tus accesos" : "Fijar en tus accesos"}
      className={cx(
        "grid h-9 w-9 shrink-0 place-items-center rounded-full transition-[opacity,background-color,color] duration-200 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        pinned
          ? "text-accent-strong hover:bg-accent-soft"
          : "text-slate-400 hover:bg-white hover:text-slate-700 sm:opacity-0 sm:group-hover:opacity-100"
      )}
    >
      <Pin className={cx("h-4 w-4", pinned && "fill-current")} strokeWidth={1.9} />
    </button>
  );
}

function SettingRow({
  item,
  pinned,
  onPin,
  onOpen,
  active,
  option,
}: {
  item: SettingItem;
  pinned: boolean;
  onPin: () => void;
  onOpen: () => void;
  active?: boolean;
  /** En la lista de resultados: la fila es una opción navegable con flechas. */
  option?: { id: string; onHover: () => void };
}) {
  return (
    <li
      className="group flex items-center gap-1 border-t border-slate-200/70 first:border-t-0"
      {...(option ? { id: option.id, role: "option", "aria-selected": Boolean(active), onMouseEnter: option.onHover } : {})}
    >
      <Link
        href={item.href}
        onClick={onOpen}
        className={cx(
          "-ml-3 flex min-w-0 flex-1 items-center gap-3.5 rounded-2xl px-3 py-2.5 outline-none transition-colors hover:bg-accent/[0.06] focus-visible:bg-accent/[0.08]",
          active && "bg-accent/[0.08]"
        )}
      >
        <IconBox icon={item.icon} size={38} />
        <span className="min-w-0 flex-1">
          <b className="block truncate font-display text-[15px] font-semibold text-slate-900">{item.title}</b>
          <span className="block truncate text-[13px] text-slate-500">{item.description}</span>
        </span>
        <StatusPill status={item.status} swatch={item.swatch} />
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-accent-strong" strokeWidth={1.8} />
      </Link>
      <PinButton pinned={pinned} onToggle={onPin} title={item.title} />
    </li>
  );
}

function ShortcutTile({
  item,
  editing,
  dragging,
  onOpen,
  onRemove,
  onMove,
  dragProps,
}: {
  item: SettingItem;
  editing: boolean;
  dragging: boolean;
  onOpen: () => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  dragProps: {
    draggable: boolean;
    onDragStart: (e: DragEvent) => void;
    onDragOver: (e: DragEvent) => void;
    onDragEnd: () => void;
  };
}) {
  const body = (
    <>
      <span className="flex items-start justify-between gap-2">
        <IconBox icon={item.icon} size={40} />
        {editing ? (
          // Ordenar también sin arrastrar (teclado y pantallas táctiles).
          <span className="flex gap-1">
            <button type="button" onClick={() => onMove(-1)} aria-label={`Mover ${item.title} antes`} className="grid h-7 w-7 place-items-center rounded-full bg-white/90 text-slate-600 shadow-sm transition hover:text-slate-900">
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
            </button>
            <button type="button" onClick={() => onMove(1)} aria-label={`Mover ${item.title} después`} className="grid h-7 w-7 place-items-center rounded-full bg-white/90 text-slate-600 shadow-sm transition hover:text-slate-900">
              <ChevronRight className="h-4 w-4" strokeWidth={2} />
            </button>
          </span>
        ) : (
          <StatusPill status={item.status} swatch={item.swatch} compact />
        )}
      </span>
      <b className="mt-4 line-clamp-2 min-w-0 font-display text-[15px] font-semibold leading-snug text-slate-900">{item.title}</b>
    </>
  );

  const shell = "zs-glass relative flex min-h-[118px] min-w-0 flex-col justify-between rounded-[22px] p-4 text-left";

  if (!editing) {
    return (
      <Link
        href={item.href}
        onClick={onOpen}
        title={item.description}
        className={cx(shell, "group outline-none transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-18px_rgba(13,27,42,.35)] focus-visible:ring-[3px] focus-visible:ring-accent/40")}
      >
        {body}
      </Link>
    );
  }

  return (
    <div
      {...dragProps}
      className={cx(shell, "cursor-grab select-none outline-dashed outline-2 outline-offset-2 outline-accent/50 active:cursor-grabbing", dragging && "opacity-40")}
      aria-label={item.title}
    >
      {body}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Quitar ${item.title} de tus accesos`}
        className="absolute -right-2 -top-2 grid h-7 w-7 place-items-center rounded-full bg-[#0d1b2a] text-white shadow-md transition hover:scale-110"
      >
        <X className="h-3.5 w-3.5" strokeWidth={2.4} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

/**
 * Centro de Configuración: buscador con teclado, accesos que la persona fija y ordena (o que se
 * sugieren solos según lo que más abre), lo que espera una decisión y todos los ajustes agrupados
 * con su estado a la vista. Las preferencias se guardan por persona en este navegador.
 */
export default function SettingsHub({
  items,
  defaults,
  storageKey,
  placeholder = "Buscar un ajuste…",
}: {
  items: SettingItem[];
  /** Accesos que se sugieren de partida, en orden. */
  defaults: string[];
  storageKey: string;
  placeholder?: string;
}) {
  const router = useRouter();
  const { prefs, ready, update } = usePrefs(storageKey);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [editing, setEditing] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  // Accesos: los fijados a mano o, si aún no los ordena, lo que más usa completado con los predeterminados.
  const custom = prefs.pins !== null;
  const shortcutIds = useMemo(() => {
    if (prefs.pins) return prefs.pins.filter((id) => byId.has(id));
    const used = Object.entries(prefs.usage)
      .filter(([id, n]) => n >= 2 && byId.has(id))
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id);
    const out = used.slice(0, MAX_SUGGESTED);
    for (const id of defaults) if (out.length < MAX_SUGGESTED && !out.includes(id) && byId.has(id)) out.push(id);
    return out;
  }, [prefs.pins, prefs.usage, byId, defaults]);
  const shortcuts = shortcutIds.map((id) => byId.get(id)!);
  const pinnedSet = new Set(shortcutIds);

  const recent = prefs.recent
    .filter((id) => byId.has(id) && !pinnedSet.has(id))
    .slice(0, MAX_RECENT)
    .map((id) => byId.get(id)!);

  const attention = items.filter((i) => i.status?.tone === "warn");

  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, SettingItem[]>();
    for (const i of items) {
      if (!map.has(i.group)) {
        map.set(i.group, []);
        order.push(i.group);
      }
      map.get(i.group)!.push(i);
    }
    return order.map((g) => ({ group: g, items: map.get(g)! }));
  }, [items]);

  const q = normalize(query.trim());
  const results = useMemo(() => {
    if (!q) return [];
    return items
      .map((i) => ({ i, r: rank(i, q) }))
      .filter((x) => x.r >= 0)
      .sort((a, b) => a.r - b.r)
      .map((x) => x.i);
  }, [items, q]);

  useEffect(() => setActive(0), [q]);

  // "/" lleva al buscador desde cualquier parte de la página (si no se está escribiendo en otro campo).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const recordOpen = useCallback(
    (id: string) =>
      update((p) => ({
        ...p,
        usage: { ...p.usage, [id]: (p.usage[id] ?? 0) + 1 },
        recent: [id, ...p.recent.filter((x) => x !== id)].slice(0, 8),
      })),
    [update]
  );

  // Al tocar algo a mano, los sugeridos pasan a ser la lista propia de la persona.
  const editPins = useCallback(
    (fn: (pins: string[]) => string[]) => update((p) => ({ ...p, pins: fn(p.pins ?? shortcutIds) })),
    [update, shortcutIds]
  );
  const togglePin = (id: string) => editPins((pins) => (pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id]));
  const removePin = (id: string) => editPins((pins) => pins.filter((x) => x !== id));
  const movePin = (id: string, dir: -1 | 1) =>
    editPins((pins) => {
      const from = pins.indexOf(id);
      const to = from + dir;
      if (from < 0 || to < 0 || to >= pins.length) return pins;
      const next = [...pins];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  const dropOn = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    editPins((pins) => {
      const from = pins.indexOf(dragId);
      const to = pins.indexOf(targetId);
      if (from < 0 || to < 0) return pins;
      const next = [...pins];
      next.splice(from, 1);
      next.splice(to, 0, dragId);
      return next;
    });
  };

  const open = (item: SettingItem) => {
    recordOpen(item.id);
    router.push(item.href);
  };

  return (
    <div className="flex flex-col gap-8">
      {/* Buscador */}
      <div className="max-w-2xl">
        <label className="relative block">
          <span className="sr-only">Buscar un ajuste</span>
          <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" strokeWidth={1.8} />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
              if (!results.length) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => (a + 1) % results.length);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => (a - 1 + results.length) % results.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                open(results[Math.min(active, results.length - 1)]);
              }
            }}
            placeholder={placeholder}
            aria-controls="settings-results"
            aria-activedescendant={results.length ? `setting-${results[active]?.id}` : undefined}
            className={cx(zs.input, "h-14 rounded-full bg-white pl-[52px] pr-14 text-[16px] shadow-[0_10px_30px_-18px_rgba(13,27,42,.35)]")}
            autoComplete="off"
          />
          <kbd className={cx("pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 rounded-md border border-slate-200 bg-white px-2 py-0.5 font-sans text-[12px] font-semibold text-slate-500 max-sm:hidden", query && "hidden")}>
            /
          </kbd>
        </label>
      </div>

      {q ? (
        // Resultados: una sola lista, con teclado (flechas y Enter).
        results.length ? (
          <section className={cx(zs.card, "max-w-3xl")} aria-label="Resultados">
            <p className={cx(zs.label, "mb-2")}>
              {results.length} {results.length === 1 ? "resultado" : "resultados"} · Enter para abrir
            </p>
            <ul id="settings-results" role="listbox" className="flex flex-col">
              {results.map((item, idx) => (
                <SettingRow
                  key={item.id}
                  item={item}
                  pinned={pinnedSet.has(item.id)}
                  onPin={() => togglePin(item.id)}
                  onOpen={() => recordOpen(item.id)}
                  active={idx === active}
                  option={{ id: `setting-${item.id}`, onHover: () => setActive(idx) }}
                />
              ))}
            </ul>
          </section>
        ) : (
          <div className={cx(zs.card, "max-w-3xl")}>
            <EmptyState title={`No encontramos "${query.trim()}"`}>Prueba con otra palabra, por ejemplo logo, correo, boxes o vacaciones.</EmptyState>
          </div>
        )
      ) : (
        <>
          {/* Lo que espera una decisión */}
          {attention.length ? (
            <section aria-label="Requiere tu atención" className="flex flex-wrap gap-2">
              {attention.map((item) => (
                <Link
                  key={item.id}
                  href={item.href}
                  onClick={() => recordOpen(item.id)}
                  className="group inline-flex items-center gap-2.5 rounded-full border border-[#e8a020]/35 bg-[#fdf6e8] py-2 pl-3 pr-4 text-[14px] text-[#6b4708] transition hover:border-[#e8a020]/60 hover:bg-[#fdf1dc]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#b7791f]" strokeWidth={2} />
                  <span>
                    <b className="font-semibold">{item.title}:</b> {item.status?.label}
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" strokeWidth={1.8} />
                </Link>
              ))}
            </section>
          ) : null}

          {/* Accesos directos */}
          <section aria-labelledby="settings-shortcuts" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="settings-shortcuts" className="font-display text-[19px] font-bold tracking-[-0.3px] text-slate-900">
                  Tus accesos
                </h2>
                <p className="text-[13px] text-slate-500">
                  {editing
                    ? "Arrastra para ordenar o quita los que no uses. Fija más con el alfiler de cada ajuste."
                    : custom
                      ? "Los que fijaste. Cámbialos con el alfiler o con Editar."
                      : "Sugeridos según lo que más abres. Fija los tuyos con el alfiler."}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {editing && custom ? (
                  <button
                    type="button"
                    onClick={() => update((p) => ({ ...p, pins: null }))}
                    className={cx(zs.btn.base, zs.btn.sm, "border-transparent bg-transparent text-slate-600 hover:text-slate-900")}
                  >
                    <RotateCcw className="h-4 w-4" strokeWidth={1.8} />
                    Volver a los sugeridos
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    if (!editing && !custom) update((p) => ({ ...p, pins: shortcutIds }));
                    setEditing((v) => !v);
                  }}
                  className={cx(zs.btn.base, zs.btn.sm, editing ? zs.btn.primary : zs.btn.quiet)}
                  aria-pressed={editing}
                >
                  {editing ? "Listo" : "Editar"}
                </button>
              </div>
            </div>

            {!ready ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" aria-hidden="true">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="zs-glass h-[124px] rounded-[22px] opacity-60" />
                ))}
              </div>
            ) : shortcuts.length ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                {shortcuts.map((item) => (
                  <ShortcutTile
                    key={item.id}
                    item={item}
                    editing={editing}
                    dragging={dragId === item.id}
                    onOpen={() => recordOpen(item.id)}
                    onRemove={() => removePin(item.id)}
                    onMove={(dir) => movePin(item.id, dir)}
                    dragProps={{
                      draggable: editing,
                      onDragStart: (e) => {
                        setDragId(item.id);
                        e.dataTransfer.effectAllowed = "move";
                      },
                      onDragOver: (e) => {
                        e.preventDefault();
                        dropOn(item.id);
                      },
                      onDragEnd: () => setDragId(null),
                    }}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-[22px] border-2 border-dashed border-slate-200 px-5 py-6 text-center text-[14px] text-slate-500">
                No tienes accesos fijados. Toca el <Pin className="inline h-4 w-4 align-[-3px]" strokeWidth={1.9} /> de cualquier ajuste para tenerlo aquí.
              </div>
            )}

            {recent.length && !editing ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="inline-flex items-center gap-1.5 text-[13px] text-slate-500">
                  <Clock3 className="h-4 w-4" strokeWidth={1.8} />
                  Abriste hace poco:
                </span>
                {recent.map((item) => (
                  <Link
                    key={item.id}
                    href={item.href}
                    onClick={() => recordOpen(item.id)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/80 bg-white/75 px-3 py-1.5 text-[13px] font-medium text-slate-700 shadow-sm transition hover:border-accent hover:text-slate-900"
                  >
                    <item.icon className="h-3.5 w-3.5 text-accent-strong" strokeWidth={1.9} />
                    {item.title}
                  </Link>
                ))}
              </div>
            ) : null}
          </section>

          {/* Todos los ajustes */}
          <section aria-labelledby="settings-all" className="flex flex-col gap-3">
            <h2 id="settings-all" className="font-display text-[19px] font-bold tracking-[-0.3px] text-slate-900">
              Todos los ajustes
            </h2>
            <div className="grid items-start gap-5 xl:grid-cols-2">
              {groups.map(({ group, items: list }) => (
                <section key={group} className={cx(zs.card, "!py-4")} aria-label={group}>
                  <h3 className={cx(zs.label, "mb-1 flex items-center justify-between")}>
                    {group}
                    <span className="font-medium normal-case tracking-normal text-slate-400">{list.length}</span>
                  </h3>
                  <ul className="flex flex-col">
                    {list.map((item) => (
                      <SettingRow key={item.id} item={item} pinned={pinnedSet.has(item.id)} onPin={() => togglePin(item.id)} onOpen={() => recordOpen(item.id)} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
