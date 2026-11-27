"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Building2, CalendarDays, Link2, MapPin, MoreHorizontal, Pencil, Repeat, Share2, Users, XCircle } from "lucide-react";
import { dayLabel, whenLabel } from "@/lib/events/format";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import type { EventItem } from "./types";

const initials = (name: string | null) =>
  (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("") || "?";

/** Línea de fecha de la tarjeta: "mañana a las 19:00", "En curso" o "Cancelado". */
function DateLine({ event, now }: { event: Pick<EventItem, "status" | "next" | "live" | "startAt" | "frequency" | "frequencyLabel">; now: Date }) {
  if (event.status === "CANCELLED") {
    return <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500"><XCircle className="h-4 w-4" />Cancelado</span>;
  }
  if (event.live) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-emerald-700">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
        </span>
        En curso
      </span>
    );
  }
  if (!event.next) {
    return <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500"><CalendarDays className="h-4 w-4" />Terminó el {dayLabel(new Date(event.startAt), now)}</span>;
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold text-accent-strong">
      <CalendarDays className="h-4 w-4 shrink-0" />
      {whenLabel(new Date(event.next.startAt), now)}
    </span>
  );
}

/** La tarjeta sin acciones: la usan la lista y la vista previa del paso "Revisión". */
export function EventPreview({
  event,
  now,
  footer,
}: {
  event: Pick<EventItem, "title" | "description" | "coverUrl" | "location" | "locationLabel" | "hostName" | "status" | "next" | "live" | "startAt" | "frequency" | "frequencyLabel" | "taken" | "capacity">;
  now: Date;
  footer?: ReactNode;
}) {
  const LocIcon = event.location === "CLINIC" ? Building2 : MapPin;
  return (
    <>
      {event.coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={event.coverUrl} alt="" className="aspect-[5/2] w-full rounded-t-[inherit] object-cover" />
      ) : null}
      <div className="flex flex-col gap-2 p-5 max-sm:p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <DateLine event={event} now={now} />
            {event.frequency !== "NONE" && event.status !== "CANCELLED" ? (
              <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-slate-900/[0.05] px-2 py-0.5 text-[11.5px] font-medium text-slate-600" title={event.frequencyLabel}>
                <Repeat className="h-3 w-3 shrink-0" />
                <span className="max-w-[160px] truncate">{event.frequencyLabel}</span>
              </span>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {event.hostName ? (
              <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-accent to-accent-2 font-display text-[10.5px] font-bold text-on-accent" title={`A cargo: ${event.hostName}`}>
                {initials(event.hostName)}
              </span>
            ) : null}
            <span
              className="inline-flex items-center gap-1 rounded-full bg-slate-900/[0.06] px-2 py-1 text-[12px] font-semibold tabular-nums text-slate-700"
              title={event.capacity ? `${event.taken} inscritos de ${event.capacity} cupos` : `${event.taken} inscritos`}
            >
              <Users className="h-3.5 w-3.5" />
              {event.capacity ? `${event.taken}/${event.capacity}` : event.taken}
            </span>
          </div>
        </div>
        <h3 className={cn("font-display text-[18px] font-bold leading-snug tracking-[-0.3px] text-slate-900", event.status === "CANCELLED" && "text-slate-500 line-through decoration-slate-400")}>
          {event.title || "Tu evento"}
        </h3>
        {event.description ? <p className="line-clamp-2 whitespace-pre-line text-[13.5px] leading-relaxed text-slate-600">{event.description}</p> : null}
        <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[13px] text-slate-600">
          <LocIcon className="h-4 w-4 shrink-0 text-slate-500" />
          <span className="truncate">{event.locationLabel || "Sin lugar"}</span>
          {event.hostName ? <span className="hidden shrink-0 text-slate-400 sm:inline">· con {event.hostName}</span> : null}
        </p>
      </div>
      {footer}
    </>
  );
}

export default function EventCard({
  event,
  now,
  onOpen,
  onShare,
  onEdit,
  onCancel,
  onCopyLink,
}: {
  event: EventItem;
  now: Date;
  onOpen: () => void;
  onShare: () => void;
  onEdit: () => void;
  onCancel: () => void;
  onCopyLink: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const active = event.status === "SCHEDULED";
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  return (
    <article
      className={cn(
        "zs-glass zs-lift group relative flex cursor-pointer flex-col rounded-[24px] text-left",
        !active && "opacity-80"
      )}
      onClick={onOpen}
    >
      <EventPreview
        event={event}
        now={now}
        footer={
          <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-900/[0.06] px-4 py-3">
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={stop(() => setMenu((v) => !v))}
                className="grid h-9 w-9 place-items-center rounded-full text-slate-500 transition hover:bg-slate-900/[0.06] hover:text-slate-900"
                aria-label={`Más opciones de ${event.title}`}
                aria-haspopup="menu"
                aria-expanded={menu}
              >
                <MoreHorizontal className="h-5 w-5" />
              </button>
              {menu ? (
                <div role="menu" className="zs-glass-strong zs-menu-in absolute bottom-11 left-0 z-20 w-56 rounded-[18px] p-1.5 [transform-origin:bottom_left]" onClick={(e) => e.stopPropagation()}>
                  {event.can.manage && active ? (
                    <button type="button" role="menuitem" onClick={() => { setMenu(false); onEdit(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] text-slate-700 hover:bg-white/70">
                      <Pencil className="h-4 w-4" /> Editar evento
                    </button>
                  ) : null}
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); onCopyLink(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] text-slate-700 hover:bg-white/70">
                    <Link2 className="h-4 w-4" /> Copiar enlace del evento
                  </button>
                  {event.can.manage && active ? (
                    <button type="button" role="menuitem" onClick={() => { setMenu(false); onCancel(); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] text-[#b91c1c] hover:bg-rose-50">
                      <XCircle className="h-4 w-4" /> Cancelar evento
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {active ? (
                <button type="button" onClick={stop(onShare)} className={btnClass("quiet", "sm", "px-3.5")}>
                  <Share2 className="h-4 w-4" /> Compartir
                </button>
              ) : null}
              <button type="button" onClick={stop(onOpen)} className={btnClass("ghost", "sm", "px-3.5")}>
                <Users className="h-4 w-4" /> Inscritos
                {event.waitlist ? <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-800">+{event.waitlist}</span> : null}
              </button>
            </div>
          </div>
        }
      />
    </article>
  );
}
