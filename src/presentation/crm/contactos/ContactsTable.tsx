"use client";

/**
 * Tabla de Contactos. Las columnas se acomodan al ancho disponible (origen y etiquetas aparecen
 * cuando caben) y las filas se dibujan de a 120 a medida que se baja, para que una sede con miles de
 * contactos abra al tiro. Al pasar el cursor aparecen WhatsApp y Llamar.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CalendarClock, Phone } from "lucide-react";
import type { ContactDTO } from "@/lib/crm/contacts";
import { readableDateTime } from "@/lib/chileTime";
import { cn } from "@/presentation/ui/cn";
import { ChannelIcon } from "@/presentation/interesados/components/channels";
import { ago, initialsOf } from "@/presentation/interesados/leadInsights";
import type { LeadChannel } from "@/domain/leads/entities/Lead";
import { channelLabel } from "./useContacts";
import { ConsentToggle, LifecycleChip, ScoreBar, TagChips } from "./parts";
import { DEFAULT_COLUMNS, type ColumnPrefs } from "./extras";

type Props = {
  rows: ContactDTO[];
  selected: Set<string>;
  now: Date;
  canPatients: boolean;
  onToggle: (key: string) => void;
  onToggleAll: (keys: string[], on: boolean) => void;
  onOpen: (key: string) => void;
  onConsent: (key: string, value: boolean | null) => void;
  empty: ReactNode;
};

const PAGE = 120;
const SHORT_DATE = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short" });
const shortDate = (iso: string) => SHORT_DATE.format(new Date(iso)).replace(".", "");

export default function ContactsTable({ rows, selected, now, canPatients, onToggle, onToggleAll, onOpen, onConsent, empty, columns = DEFAULT_COLUMNS }: Props & { columns?: ColumnPrefs }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1200);
  const [limit, setLimit] = useState(PAGE);

  // Ancho real del contenedor (no de la ventana): el menú lateral y el detalle le quitan espacio.
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Otra lista u otro filtro: se vuelve a la primera página.
  useEffect(() => setLimit(PAGE), [rows]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || limit >= rows.length) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setLimit((l) => l + PAGE), { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [limit, rows.length]);

  // Columnas elegidas por la persona (D-181); en pantallas angostas algunas se ocultan solas.
  // En el celular quedan el nombre (con su teléfono) y en qué va: el resto está al abrir a la persona.
  const narrow = width < 620;
  const showScore = columns.score && width >= 760;
  const showOrigin = columns.origin && width >= 1000;
  const showTags = columns.tags && width >= 1180;
  const showEmail = columns.email && width >= 900;
  const showCreated = columns.created && width >= 820;
  const cols = [
    narrow ? "24px" : "36px",
    narrow ? "minmax(0,1fr)" : "minmax(190px,1.6fr)",
    narrow ? "max-content" : "148px",
    showScore ? "150px" : null,
    narrow ? null : "108px",
    showOrigin ? "minmax(150px,1fr)" : null,
    showTags ? "minmax(140px,0.9fr)" : null,
    showEmail ? "minmax(160px,1fr)" : null,
    showCreated ? "96px" : null,
    narrow ? null : "52px",
  ]
    .filter(Boolean)
    .join(" ");
  const grid = { gridTemplateColumns: cols } as CSSProperties;
  const visible = rows.slice(0, limit);
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.key));
  const someOn = !allOn && rows.some((r) => selected.has(r.key));

  return (
    <div ref={wrapRef} role="table" aria-label="Contactos" aria-rowcount={rows.length} className="relative h-full min-h-0 overflow-y-auto">
      <div role="row" className="sticky top-0 z-10 grid items-center gap-3 border-b border-slate-100 bg-white/95 px-4 py-2.5 text-xs font-medium text-slate-500 backdrop-blur" style={grid}>
        <span role="columnheader" className="flex items-center">
          <input
            type="checkbox"
            checked={allOn}
            ref={(el) => {
              if (el) el.indeterminate = someOn;
            }}
            onChange={(e) => onToggleAll(rows.map((r) => r.key), e.target.checked)}
            aria-label={allOn ? "Quitar la selección" : `Seleccionar los ${rows.length}`}
            className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-[rgb(var(--rd-accent-strong))]"
          />
        </span>
        <span role="columnheader">Nombre</span>
        <span role="columnheader">En qué va</span>
        {showScore ? <span role="columnheader">Interés</span> : null}
        {narrow ? null : <span role="columnheader">Último contacto</span>}
        {showOrigin ? <span role="columnheader">Origen y etapa</span> : null}
        {showTags ? <span role="columnheader">Etiquetas</span> : null}
        {showEmail ? <span role="columnheader">Correo</span> : null}
        {showCreated ? <span role="columnheader">Llegó</span> : null}
        {narrow ? null : (
          <span role="columnheader" className="text-center" title="Acepta recibir mensajes">
            Acepta
          </span>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="px-6 py-14 text-center">{empty}</div>
      ) : (
        visible.map((c, i) => {
          const on = selected.has(c.key);
          const phone = c.phone.replace(/[^0-9]/g, "");
          return (
            <div
              key={c.key}
              role="row"
              aria-selected={on}
              onClick={() => onOpen(c.key)}
              className={cn(
                "zs-row-in zs-quick-host group grid cursor-pointer items-center gap-3 border-b border-slate-100/80 px-4 py-2.5 transition-colors duration-150",
                on ? "bg-accent-mist/50" : "hover:bg-slate-50/80",
              )}
              style={{ ...grid, "--k": i } as CSSProperties}
            >
              <span role="cell" onClick={(e) => e.stopPropagation()} className="flex items-center">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => onToggle(c.key)}
                  aria-label={`Seleccionar a ${c.name}`}
                  className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-[rgb(var(--rd-accent-strong))]"
                />
              </span>

              <span role="cell" className="relative flex min-w-0 items-center gap-2.5">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">{initialsOf(c.name)}</span>
                <span className="min-w-0 [@media(hover:hover)]:group-hover:pr-16">
                  <span className="flex items-center gap-1.5">
                    <span data-pii className="truncate text-sm font-medium text-slate-900">{c.name}</span>
                    {c.dup.length ? (
                      <span className="shrink-0 rounded-full bg-[#fdf3e1] px-1.5 py-px text-[11px] font-semibold text-[#a14806]" title="Mismo teléfono o correo que otro contacto">
                        ¿Repetido?
                      </span>
                    ) : null}
                  </span>
                  <span data-pii className="block truncate text-xs text-slate-500">
                    {c.kind === "patient" ? (c.visits ? `Paciente · ${c.visits} ${c.visits === 1 ? "atención" : "atenciones"}` : "Paciente") : "Interesado"}
                    {c.phone ? ` · ${c.phone}` : c.email ? ` · ${c.email}` : ""}
                  </span>
                </span>
                {phone ? (
                  <span className="zs-quick absolute right-0 flex items-center gap-0.5 bg-transparent" onClick={(e) => e.stopPropagation()}>
                    <a href={`https://wa.me/${phone}`} target="_blank" rel="noopener noreferrer" title="WhatsApp" aria-label={`WhatsApp a ${c.name}`} className="grid h-7 w-7 place-items-center rounded-md text-slate-400 transition-colors hover:bg-white hover:text-slate-900">
                      <ChannelIcon channel="whatsapp" className="h-3.5 w-3.5" />
                    </a>
                    <a href={`tel:${c.phone.replace(/[^+0-9]/g, "")}`} title="Llamar" aria-label={`Llamar a ${c.name}`} className="grid h-7 w-7 place-items-center rounded-md text-slate-400 transition-colors hover:bg-white hover:text-slate-900">
                      <Phone className="h-3.5 w-3.5" strokeWidth={2} />
                    </a>
                  </span>
                ) : null}
              </span>

              <span role="cell" className="min-w-0">
                <LifecycleChip value={c.lifecycle} />
              </span>

              {showScore ? (
                <span role="cell" className="min-w-0">
                  <ScoreBar score={c.score} tier={c.tier} />
                </span>
              ) : null}

              {narrow ? null : (
                <span role="cell" className="truncate text-[13px] text-slate-600" title={c.lastTouchAt ? readableDateTime(c.lastTouchAt) : undefined}>
                  {c.lastTouchAt ? ago(c.lastTouchAt, now) : <span className="text-slate-400">Sin contacto</span>}
                </span>
              )}

              {showOrigin ? (
                <span role="cell" className="flex min-w-0 items-center gap-1.5 text-[13px] text-slate-600">
                  {c.channel ? <ChannelIcon channel={c.channel as LeadChannel} className="h-3.5 w-3.5 shrink-0" /> : null}
                  {c.stage ? (
                    <span className="flex min-w-0 items-center gap-1.5" title={c.stage.pipeline ? `${c.stage.pipeline} · ${c.stage.name}` : c.stage.name}>
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: c.stage.color }} aria-hidden="true" />
                      <span className="truncate">{c.stage.name}</span>
                    </span>
                  ) : c.nextVisitAt ? (
                    <span className="flex min-w-0 items-center gap-1 truncate" title="Próxima cita">
                      <CalendarClock className="h-3.5 w-3.5 shrink-0 text-accent-strong" strokeWidth={2} />
                      Próxima: {shortDate(c.nextVisitAt)}
                    </span>
                  ) : c.channel ? (
                    <span className="truncate">{channelLabel(c.channel)}</span>
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </span>
              ) : null}

              {showTags ? (
                <span role="cell" className="min-w-0">
                  <TagChips tags={c.tags} />
                </span>
              ) : null}

              {showEmail ? (
                <span role="cell" className="truncate text-[13px] text-slate-600" title={c.email || undefined}>
                  {c.email || <span className="text-slate-300">—</span>}
                </span>
              ) : null}

              {showCreated ? (
                <span role="cell" className="truncate text-[13px] text-slate-600">
                  {new Date(c.createdAt).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "2-digit" })}
                </span>
              ) : null}

              {narrow ? null : (
                <span role="cell" className="flex justify-center">
                  <ConsentToggle value={c.consent} disabled={c.kind === "patient" && !canPatients} onChange={(v) => onConsent(c.key, v)} />
                </span>
              )}
            </div>
          );
        })
      )}

      {limit < rows.length ? (
        <div ref={sentinel} className="flex items-center justify-center gap-2 py-4 text-xs text-slate-400">
          Mostrando {limit} de {rows.length}…
        </div>
      ) : null}
    </div>
  );
}
