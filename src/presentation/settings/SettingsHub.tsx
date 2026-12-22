"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertCircle, ArrowRight, ChevronRight, Search } from "lucide-react";
import { EmptyState, IconBox, zs } from "@/presentation/ui/zs";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");

export type SettingTone = "on" | "off" | "warn" | "info";

export type SettingItem = {
  id: string;
  group: string;
  title: string;
  /** Una frase corta: qué cambia si lo tocas. */
  description: string;
  href: string;
  icon: LucideIcon;
  /** Palabras extra para el buscador (sinónimos). */
  keywords?: string;
  /** Estado corto a la derecha: "Activa", "4 boxes", "2 por aprobar". */
  status?: { label: string; tone: SettingTone } | null;
  /** Muestra de color (por ejemplo, el color de la clínica). */
  swatch?: string | null;
  /** Solo sale en el buscador (y arriba si espera una decisión): vive en otra parte de la app. */
  searchOnly?: boolean;
};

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

const TONE: Record<SettingTone, string> = {
  on: "bg-accent-soft text-accent-strong",
  off: "bg-slate-100 text-slate-500",
  warn: "bg-[#fdf1dc] text-[#8a5a0b]",
  info: "text-slate-500",
};

function StatusPill({ status, swatch }: { status?: SettingItem["status"]; swatch?: string | null }) {
  if (!status && !swatch) return null;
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

function SettingRow({ item, active, option, where }: { item: SettingItem; active?: boolean; option?: { id: string; onHover: () => void }; where?: boolean }) {
  return (
    <li
      className="group border-t border-slate-200/70 first:border-t-0"
      {...(option ? { id: option.id, role: "option", "aria-selected": Boolean(active), onMouseEnter: option.onHover } : {})}
    >
      <Link
        href={item.href}
        className={cx("-mx-3 flex min-w-0 items-center gap-3.5 rounded-2xl px-3 py-2.5 outline-none transition-colors hover:bg-accent/[0.06] focus-visible:bg-accent/[0.08] focus-visible:ring-2 focus-visible:ring-accent/40", active && "bg-accent/[0.08]")}
      >
        <IconBox icon={item.icon} size={38} />
        <span className="min-w-0 flex-1">
          <b className="block font-display text-[15px] font-semibold text-slate-900">{item.title}</b>
          <span className="block text-[13px] leading-snug text-slate-500">{item.description}</span>
          {where ? <span className="block text-[12px] text-slate-500">{item.group}</span> : null}
        </span>
        <StatusPill status={item.status} swatch={item.swatch} />
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-accent-strong" strokeWidth={1.8} />
      </Link>
    </li>
  );
}

/**
 * Portada de Configuración: buscador, lo que espera una decisión y todos los ajustes a la vista, agrupados por
 * intención. Sin pasos intermedios: el primer clic en un ajuste ya lo abre.
 */
export default function SettingsHub({ items, placeholder = "Buscar un ajuste…" }: { items: SettingItem[]; placeholder?: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const attention = items.filter((i) => i.status?.tone === "warn");
  const groups = useMemo(() => {
    const map = new Map<string, SettingItem[]>();
    for (const i of items) if (!i.searchOnly) map.set(i.group, [...(map.get(i.group) ?? []), i]);
    return Array.from(map, ([group, list]) => ({ group, items: list }));
  }, [items]);

  const q = normalize(query.trim());
  const results = useMemo(
    () =>
      q
        ? items
            .map((i) => ({ i, r: rank(i, q) }))
            .filter((x) => x.r >= 0)
            .sort((a, b) => a.r - b.r)
            .map((x) => x.i)
        : [],
    [items, q],
  );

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

  return (
    <div className="flex flex-col gap-6">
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
                router.push(results[Math.min(active, results.length - 1)].href);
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
        results.length ? (
          <section className={cx(zs.card, "max-w-3xl")} aria-label="Resultados">
            <p className={cx(zs.label, "mb-2")}>
              {results.length} {results.length === 1 ? "resultado" : "resultados"} · Enter para abrir
            </p>
            <ul id="settings-results" role="listbox" className="flex flex-col">
              {results.map((item, idx) => (
                <SettingRow key={item.id} item={item} where active={idx === active} option={{ id: `setting-${item.id}`, onHover: () => setActive(idx) }} />
              ))}
            </ul>
          </section>
        ) : (
          <div className={cx(zs.card, "max-w-3xl")}>
            <EmptyState title={`No encontramos "${query.trim()}"`}>Prueba con otra palabra, por ejemplo logo, correo, precios o permisos.</EmptyState>
          </div>
        )
      ) : (
        <>
          {attention.length ? (
            <section aria-label="Requiere tu atención" className="flex flex-wrap gap-2">
              {attention.map((item) => (
                <Link
                  key={item.id}
                  href={item.href}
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
          <div className="gap-5 xl:columns-2">
            {groups.map(({ group, items: list }) => (
              <section key={group} className={cx(zs.card, "mb-5 break-inside-avoid !py-5")} aria-label={group}>
                <h2 className="mb-1.5 font-display text-[19px] font-bold tracking-[-0.3px] text-slate-900">{group}</h2>
                <ul className="flex flex-col">
                  {list.map((item) => (
                    <SettingRow key={item.id} item={item} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
