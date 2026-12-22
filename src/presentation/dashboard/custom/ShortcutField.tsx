"use client";

import { useMemo, useState } from "react";
import { Check, Search } from "lucide-react";
import type { WidgetConfig } from "@/lib/dashboard/catalog";
import { currentHref, destinationsFor, libraryIcon, searchDestinations, type Destination } from "@/lib/destinations";
import { useShellContext } from "@/presentation/shell/useShell";
import { zs } from "@/presentation/ui/zs";
import { IconBadge } from "./icons";
import { DEFAULT_LINK } from "./tools";

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

/** «Acceso directo»: a qué pantalla o acción lleva y con qué nombre. Solo ofrece lo que la persona puede abrir. */
export function ShortcutField({ widget, onChange }: { widget: WidgetConfig; onChange: (next: WidgetConfig) => void }) {
  const ctx = useShellContext()?.ctx ?? null;
  const [query, setQuery] = useState("");
  const all = useMemo(() => (ctx ? destinationsFor(ctx) : []), [ctx]);
  const found = searchDestinations(all, query);
  const link = widget.link ?? DEFAULT_LINK;
  const current = all.find((d) => d.href === currentHref(link.href));

  const pick = (d: Destination) => {
    // El nombre y el dibujo siguen al destino mientras la persona no los haya cambiado.
    const ownLabel = widget.link && current && link.label !== current.label;
    const ownIcon = widget.icon && current && widget.icon.name !== libraryIcon(current.icon);
    onChange({
      ...widget,
      link: { href: d.href, label: ownLabel ? link.label : d.label },
      icon: ownIcon ? widget.icon : { name: libraryIcon(d.icon), color: widget.icon?.color ?? "turquesa", size: widget.icon?.size ?? "lg" },
    });
  };

  return (
    <>
      <div className="mb-6">
        <span className={cx(zs.label, "mb-2 block")}>¿A dónde lleva?</span>
        <label className="relative block">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" strokeWidth={1.8} aria-hidden />
          <input className={cx(zs.input, "rounded-full pl-11")} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Gastos, agendar, convenios…" aria-label="Buscar a dónde lleva" />
        </label>
        <div role="radiogroup" aria-label="A dónde lleva" className="mt-2 max-h-[280px] overflow-y-auto rounded-2xl border border-white/80 bg-white/50 p-1.5">
          {Array.from(new Set(found.map((d) => d.section))).map((section) => (
            <div key={section}>
              <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{section}</p>
              {found
                .filter((d) => d.section === section)
                .map((d) => {
                  const active = d.href === current?.href;
                  return (
                    <button
                      key={d.href}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      title={d.description}
                      onClick={() => pick(d)}
                      className={cx("flex min-h-[42px] w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-[13.5px] font-medium", active ? "bg-accent/15 text-accent-deep" : "text-slate-800 hover:bg-white")}
                    >
                      <IconBadge icon={{ name: libraryIcon(d.icon), color: "gris", size: "sm" }} />
                      <span className="min-w-0 flex-1">{d.label}</span>
                      {active ? <Check className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden /> : null}
                    </button>
                  );
                })}
            </div>
          ))}
          {!found.length ? <p className="px-3 py-4 text-[13px] text-slate-500">No hay pantallas con ese nombre.</p> : null}
        </div>
      </div>

      <label className="mb-6 block">
        <span className={cx(zs.label, "mb-2 block")}>Nombre del botón</span>
        <input
          className={zs.input}
          value={link.label}
          maxLength={60}
          onChange={(e) => onChange({ ...widget, link: { ...link, label: e.target.value } })}
          onBlur={(e) => {
            if (!e.target.value.trim()) onChange({ ...widget, link: { ...link, label: current?.label ?? DEFAULT_LINK.label } });
          }}
        />
      </label>
    </>
  );
}
