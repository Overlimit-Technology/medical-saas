"use client";

import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ArrowLeft, Eye, EyeOff, Lock, Pin, PinOff, Plus, Search } from "lucide-react";
import { destinationsFor, searchDestinations } from "@/lib/destinations";
import { GROUP_LABEL, GROUP_OF, MAX_PINNED, SETTINGS_HREF, buildMenu, isLocked, moveModule, movePinned, toggleHidden, togglePin, type MenuLayout } from "@/lib/menu";
import type { AccessContext, ModuleKey, Workspace } from "@/lib/navigation";
import { screenIcon as glyph } from "./screenIcons";

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

const mini = "grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-500 outline-none transition-colors hover:bg-white hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-40";

function Grip({ label, onDown, onKey }: { label: string; onDown: (e: ReactPointerEvent<HTMLButtonElement>) => void; onKey: (e: ReactKeyboardEvent) => void }) {
  return (
    <button
      type="button"
      aria-label={`Mover ${label} (flechas arriba y abajo)`}
      title="Arrastra para ordenar"
      onPointerDown={onDown}
      onKeyDown={onKey}
      className="grid h-9 w-6 shrink-0 cursor-grab touch-none place-items-center rounded-lg text-slate-400 outline-none hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-accent/60 active:cursor-grabbing"
    >
      <svg viewBox="0 0 16 16" className="h-4 w-4 fill-current" aria-hidden="true">
        {[4, 8, 12].flatMap((y) => [5, 11].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />))}
      </svg>
    </button>
  );
}

/**
 * Fijar, ocultar y ordenar el menú. Lo usan la barra lateral (cada persona) y los cargos (menú inicial).
 * `workspace` deja ver solo un espacio (Clínica o CRM); sin él se ven los dos, como en los cargos.
 */
export default function MenuEditor({ ctx, value, onChange, workspace }: { ctx: AccessContext; value: MenuLayout; onChange: (next: MenuLayout) => void; workspace?: Workspace }) {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(value);
  latest.current = value;

  const view = useMemo(() => buildMenu(ctx, value), [ctx, value]);
  const options = useMemo(() => destinationsFor(ctx).filter((d) => d.href !== SETTINGS_HREF && !value.pinned.includes(d.href)), [ctx, value.pinned]);
  const found = searchDestinations(options, query);
  const full = value.pinned.length >= MAX_PINNED;

  /** Mueve `id` al lugar de `over`: los dos son del mismo grupo (`list`). */
  const move = (list: string, id: string, over: string) => {
    const v = latest.current;
    const next = list === "pinned" ? movePinned(v, id, over) : moveModule(ctx, v, id as ModuleKey, over as ModuleKey);
    latest.current = next;
    onChange(next);
  };

  const startDrag = (list: string, id: string) => (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    setDragging(id);
    const pid = e.pointerId;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      const rows = Array.from(root.current?.querySelectorAll<HTMLElement>("[data-sort]") ?? []).filter((r) => r.dataset.sort === list);
      const over = rows.find((r) => {
        const b = r.getBoundingClientRect();
        return ev.clientY >= b.top && ev.clientY <= b.bottom;
      });
      if (over?.dataset.id && over.dataset.id !== id) move(list, id, over.dataset.id);
    };
    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      setDragging(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };

  const keyMove = (list: string, ids: string[], id: string) => (e: ReactKeyboardEvent) => {
    const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    const over = ids[ids.indexOf(id) + step];
    if (over) move(list, id, over);
  };

  const row = (o: { list: string; id: string; ids: string[]; label: string; icon: string; actions: ReactNode }) => {
    const Icon = glyph(o.icon);
    return (
      <li
        key={o.id}
        data-sort={o.list}
        data-id={o.id}
        className={cx("flex h-11 items-center gap-1 rounded-2xl pr-1 transition-colors", dragging === o.id ? "bg-white shadow-[0_8px_22px_-10px_rgba(13,27,42,.45)]" : "hover:bg-white/60")}
      >
        <Grip label={o.label} onDown={startDrag(o.list, o.id)} onKey={keyMove(o.list, o.ids, o.id)} />
        <Icon className="h-[18px] w-[18px] shrink-0 text-slate-600" strokeWidth={1.8} aria-hidden />
        <span className="min-w-0 flex-1 truncate pl-1.5 text-[13.5px] font-medium text-slate-800" title={o.label}>{o.label}</span>
        {o.actions}
      </li>
    );
  };

  const heading = "px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500";

  if (adding) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1">
          <button type="button" className={mini} aria-label="Volver a tu menú" onClick={() => { setAdding(false); setQuery(""); }}>
            <ArrowLeft className="h-4 w-4" strokeWidth={2} />
          </button>
          <b className="text-[14px] text-slate-900">Agregar un acceso</b>
        </div>
        <label className="flex h-10 items-center gap-2 rounded-full border border-white/80 bg-white/80 px-3 text-slate-500 focus-within:border-accent">
          <Search className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden />
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Gastos, convenios…" aria-label="Buscar una pantalla" className="min-w-0 flex-1 bg-transparent text-[13.5px] text-slate-900 outline-none placeholder:text-slate-500" />
        </label>
        {Array.from(new Set(found.map((d) => d.section))).map((section) => (
          <section key={section} aria-label={section}>
            <h3 className={cx(heading, "pt-2")}>{section}</h3>
            <ul>
              {found.filter((d) => d.section === section).map((d) => {
                const Icon = glyph(d.icon);
                return (
                  <li key={d.href}>
                    <button
                      type="button"
                      title={d.description}
                      onClick={() => { onChange(togglePin(value, d.href)); setAdding(false); setQuery(""); }}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-2xl px-2 py-1.5 text-left text-[13.5px] font-medium text-slate-800 outline-none hover:bg-white/80 focus-visible:ring-2 focus-visible:ring-accent/60"
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0 text-slate-600" strokeWidth={1.8} aria-hidden />
                      <span className="min-w-0 flex-1">{d.label}</span>
                      <Plus className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={2} aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {!found.length ? <p className="px-2 py-3 text-[13px] text-slate-500">No hay pantallas con ese nombre.</p> : null}
      </div>
    );
  }

  const sections = view.sections.filter((s) => !workspace || s.workspace === workspace);
  const hidden = view.hidden.filter((m) => !workspace || m.workspace === workspace);

  return (
    <div ref={root} className={cx("flex flex-col gap-3", dragging && "select-none")}>
      <section aria-label="Mis accesos">
        <h3 className={heading}>Mis accesos</h3>
        {view.pinned.length ? (
          <ul>
            {view.pinned.map((p) =>
              row({
                list: "pinned",
                id: p.href,
                ids: view.pinned.map((x) => x.href),
                label: p.label,
                icon: p.icon,
                actions: (
                  <button type="button" className={mini} aria-label={`Quitar ${p.label} de mis accesos`} title="Quitar de mis accesos" onClick={() => onChange(togglePin(value, p.href))}>
                    <PinOff className="h-4 w-4" strokeWidth={1.8} />
                  </button>
                ),
              }),
            )}
          </ul>
        ) : (
          <p className="px-2 text-[12.5px] leading-snug text-slate-500">Lo que más usas, siempre arriba.</p>
        )}
        <button
          type="button"
          disabled={full}
          onClick={() => setAdding(true)}
          className="mt-1.5 flex h-10 w-full items-center justify-center gap-2 rounded-full border border-dashed border-accent/60 text-[13px] font-semibold text-accent-deep outline-none hover:bg-white/70 focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden /> {full ? `Máximo ${MAX_PINNED} accesos` : "Agregar un acceso"}
        </button>
      </section>

      {sections.map(({ group, items }) => (
        <section key={group} aria-label={GROUP_LABEL[group]}>
          <h3 className={heading}>{GROUP_LABEL[group]}</h3>
          <ul>
            {items.map((m) =>
              row({
                list: GROUP_OF[m.key],
                id: m.key,
                ids: items.map((x) => x.key),
                label: m.shortLabel ?? m.label,
                icon: m.icon,
                actions: (
                  <>
                    <button type="button" className={mini} disabled={full} aria-label={`Fijar ${m.label} arriba`} title="Fijar arriba" onClick={() => onChange(togglePin(value, m.href))}>
                      <Pin className="h-4 w-4" strokeWidth={1.8} />
                    </button>
                    {isLocked(m.key) ? (
                      <span className="grid h-8 w-8 shrink-0 place-items-center text-slate-300" title="Siempre visible">
                        <Lock className="h-3.5 w-3.5" strokeWidth={2} aria-label="Siempre visible" />
                      </span>
                    ) : (
                      <button type="button" className={mini} aria-label={`Ocultar ${m.label}`} title="Ocultar" onClick={() => onChange(toggleHidden(value, m.key))}>
                        <Eye className="h-4 w-4" strokeWidth={1.8} />
                      </button>
                    )}
                  </>
                ),
              }),
            )}
          </ul>
        </section>
      ))}

      {hidden.length ? (
        <section aria-label="Ocultos">
          <h3 className={heading}>Ocultos</h3>
          <ul>
            {hidden.map((m) => {
              const Icon = glyph(m.icon);
              return (
                <li key={m.key} className="flex h-10 items-center gap-1 rounded-2xl pl-2 pr-1 text-slate-400 hover:bg-white/50">
                  <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} aria-hidden />
                  <span className="min-w-0 flex-1 truncate pl-1.5 text-[13.5px] text-slate-500">{m.label}</span>
                  <button type="button" className={mini} aria-label={`Mostrar ${m.label}`} title="Mostrar" onClick={() => onChange(toggleHidden(value, m.key))}>
                    <EyeOff className="h-4 w-4" strokeWidth={1.8} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
