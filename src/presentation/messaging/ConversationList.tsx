"use client";

import { useState, type ReactNode } from "react";
import { CHANNEL_META, STATUS_META, type InboxChannel, type InboxConversation, type InboxStatus, type InboxTab } from "@/domain/messaging/entities";
import { SearchIcon, SparkIcon, SunMoonIcon } from "./icons";
import { initials, listTime, previewOf } from "./format";
import { THEME_LABELS, type CrmTheme } from "./useCrmTheme";

export type ListFilters = {
  tab: InboxTab;
  channel: InboxChannel | "all";
  status: InboxStatus | "all";
  unreadOnly: boolean;
  overdueOnly: boolean;
  q: string;
  /** Carpeta (D-183): bandeja, destacadas, archivo o spam. */
  folder: "inbox" | "starred" | "archive" | "spam" | "snoozed";
};

export const EMPTY_FILTERS: ListFilters = { tab: "all", channel: "all", status: "all", unreadOnly: false, overdueOnly: false, q: "", folder: "inbox" };

/** Pospuesta: tiene hora de vuelta y todavía no llega. */
export function isSnoozed(item: { snoozedUntil?: string | null }, now = Date.now()) {
  return !!item.snoozedUntil && Date.parse(item.snoozedUntil) > now;
}

/** Hora ISO para posponer: `hours` desde ahora, o «tomorrow» = mañana 9:00 (Chile). */
export function snoozeUntil(hours: number | "tomorrow"): string {
  if (hours !== "tomorrow") return new Date(Date.now() + hours * 3_600_000).toISOString();
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
}

const fold = (text: string) => text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function filterConversations(items: InboxConversation[], filters: ListFilters, userId: string, hits?: Map<string, string>) {
  const q = fold(filters.q.trim());
  return items.filter((item) => {
    const folder = item.folder ?? "inbox";
    const snoozed = isSnoozed(item);
    if (filters.folder === "snoozed") {
      if (!snoozed) return false;
    } else if (filters.folder === "starred") {
      if (!item.starred || folder === "spam" || snoozed) return false;
    } else if (folder !== filters.folder || (filters.folder === "inbox" && snoozed)) {
      return false;
    }
    if (filters.tab === "mine" && item.assignedToUserId !== userId) return false;
    if (filters.tab === "unassigned" && item.assignedToUserId) return false;
    if (filters.channel !== "all" && item.channel !== filters.channel) return false;
    if (filters.status !== "all" && item.status !== filters.status) return false;
    if (filters.unreadOnly && item.unreadCount === 0) return false;
    if (q) {
      const hay = fold([item.contact.displayName, item.contact.phone ?? "", item.contact.username ?? "", item.contact.externalUserId, item.lastMessageText ?? "", item.tags.join(" ")].join(" "));
      if (!hay.includes(q) && !hits?.has(item.id)) return false;
    }
    return true;
  });
}

type Props = {
  /** Botones extra de la cabecera (p. ej. el plazo de respuesta, solo administración). */
  extraTools?: ReactNode;
  items: InboxConversation[];
  visible: InboxConversation[];
  tabs: Record<InboxTab, number>;
  filters: ListFilters;
  onFilters: (next: ListFilters) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  clinicLabel: string;
  demo: boolean;
  onDemoMenu: () => void;
  onAssistant: () => void;
  theme: CrmTheme;
  onTheme: () => void;
  loading: boolean;
  now: number;
  overdueCount: number;
  /** Coincidencias dentro de los mensajes (D-183): id de conversación → fragmento. */
  hits?: Map<string, string>;
  folderCounts?: Record<ListFilters["folder"], number>;
};

const TAB_LABELS: Array<[InboxTab, string]> = [
  ["mine", "Mías"],
  ["unassigned", "Sin asignar"],
  ["all", "Todas"],
];

const FOLDERS: Array<[ListFilters["folder"], string]> = [
  ["inbox", "Recibidos"],
  ["starred", "Destacados"],
  ["snoozed", "Para más tarde"],
  ["archive", "Archivados"],
  ["spam", "No deseados"],
];

function Pick<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: Array<{ id: T; label: string; color?: string }>; onPick: (id: T) => void }) {
  return (
    <div role="group" aria-label={label}>
      <p className="mf-t">{label}</p>
      <div className="chips">
        {options.map((o) => (
          <button key={o.id} type="button" className="chip" aria-pressed={value === o.id} onClick={() => onPick(o.id)}>
            {o.color ? <span className="dot" style={{ background: o.color }} aria-hidden="true" /> : null}
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function ConversationList(props: Props) {
  const { filters, onFilters } = props;
  const set = (patch: Partial<ListFilters>) => onFilters({ ...filters, ...patch });
  const [more, setMore] = useState(false);
  // Cuántos filtros quedan puestos con el cuadro cerrado: nadie debería buscar un mensaje sin saber que está filtrando.
  const hidden = [filters.folder !== "inbox", filters.channel !== "all", filters.status !== "all"].filter(Boolean).length;
  const channels: Array<{ id: InboxChannel | "all"; label: string; color?: string }> = [
    { id: "all", label: "Todos" },
    ...(["WHATSAPP", "INSTAGRAM", "MESSENGER", "WEB"] as const).map((id) => ({ id, label: CHANNEL_META[id].filterLabel, color: CHANNEL_META[id].color })),
  ];

  return (
    <section className="pane p-list" aria-label="Lista de conversaciones">
      <div className="lhead">
        <div className="lhead-top">
          <div style={{ minWidth: 0 }}>
            <h1>Mensajes</h1>
            <span className="clinic">
              {props.clinicLabel}
              {props.demo && (
                <>
                  {" "}
                  <button type="button" className="tag-proto" onClick={props.onDemoMenu} title="Datos de ejemplo. Pulsa para ver opciones del prototipo.">
                    Modo prototipo
                  </button>
                </>
              )}
            </span>
          </div>
          <div className="lhead-tools">
            {props.extraTools}
            <button type="button" className="btn icon-b" onClick={props.onTheme} aria-label={`Tema: ${THEME_LABELS[props.theme]}. Cambiar tema`} title={`Tema: ${THEME_LABELS[props.theme]}`}>
              <SunMoonIcon />
            </button>
            <button type="button" className="btn icon-b" onClick={props.onAssistant} aria-label="Preguntar a la IA" title="Preguntar a la IA">
              <SparkIcon />
            </button>
          </div>
        </div>
        <div className="seg tabs" role="group" aria-label="Filtrar por asignación">
          {TAB_LABELS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={filters.tab === id} onClick={() => set({ tab: id })}>
              {label}
              <span className="n">{props.tabs[id]}</span>
            </button>
          ))}
        </div>
        <div className="search">
          <SearchIcon />
          <label className="sr" htmlFor="q-search">Buscar conversaciones</label>
          <input id="q-search" type="search" placeholder="Buscar por nombre, teléfono o mensaje" value={filters.q} onChange={(event) => set({ q: event.target.value })} />
        </div>
        <div className="chips">
          <button type="button" className="chip" aria-pressed={filters.unreadOnly} onClick={() => set({ unreadOnly: !filters.unreadOnly })}>
            No leídos
          </button>
          {props.overdueCount > 0 || filters.overdueOnly ? (
            <button type="button" className="chip" aria-pressed={filters.overdueOnly} title="Llevan más tiempo sin respuesta que el que definió la clínica" onClick={() => set({ overdueOnly: !filters.overdueOnly })}>
              Atrasadas ({props.overdueCount})
            </button>
          ) : null}
          <button type="button" className="chip" aria-expanded={more} aria-controls="inbox-filters" onClick={() => setMore((v) => !v)}>
            Filtros{hidden ? ` (${hidden})` : ""}
          </button>
          {hidden ? (
            <button type="button" className="chip" onClick={() => set({ folder: "inbox", channel: "all", status: "all" })}>
              Quitar filtros
            </button>
          ) : null}
        </div>
        {more ? (
          <div id="inbox-filters" className="more-filters">
            <Pick
              label="Dónde están"
              value={filters.folder}
              onPick={(folder) => set({ folder })}
              options={FOLDERS.map(([id, label]) => ({ id, label: props.folderCounts && id !== "inbox" && props.folderCounts[id] ? `${label} (${props.folderCounts[id]})` : label }))}
            />
            <Pick label="Por dónde escribieron" value={filters.channel} onPick={(channel) => set({ channel })} options={channels} />
            <Pick
              label="En qué están"
              value={filters.status}
              onPick={(status) => set({ status })}
              options={[
                { id: "all", label: "Todas" },
                { id: "OPEN", label: "Abiertas" },
                { id: "PENDING", label: "Pendientes" },
                { id: "RESOLVED", label: "Resueltas" },
              ]}
            />
          </div>
        ) : null}
      </div>
      <div className="llist" role="list">
        {props.visible.map((item) => {
          const channel = CHANNEL_META[item.channel];
          const status = STATUS_META[item.status];
          const expired = item.channel === "WHATSAPP" && (!item.windowExpiresAt || new Date(item.windowExpiresAt).getTime() <= props.now);
          return (
            <div role="listitem" key={item.id}>
              <button type="button" className="item" aria-current={item.id === props.selectedId} onClick={() => props.onSelect(item.id)}>
                <span className="av" aria-hidden="true">
                  {initials(item.contact.displayName)}
                  <span className="chb" style={{ background: channel.color }}>{channel.short}</span>
                </span>
                <span style={{ minWidth: 0, display: "block" }}>
                  <span className="it-top">
                    <span className="it-name" data-pii>{item.contact.displayName}</span>
                    <span className="it-time mono">{listTime(item.lastMessageAt, new Date(props.now))}</span>
                  </span>
                  <span data-pii className={item.unreadCount ? "it-prev unread" : "it-prev"}>{props.hits?.get(item.id) ? `«${props.hits.get(item.id)}»` : previewOf(item)}</span>
                  <span className="it-meta">
                    <span className="sr">{channel.label}.</span>
                    <span className={`pill ${status.cls}`}>{status.label}</span>
                    {expired && <span className="pill neutral" title="WhatsApp deja escribir libremente solo 24 horas desde el último mensaje de la persona. Después se retoma con un mensaje aprobado.">Pasaron 24 h</span>}
                    <span className="who">{item.assignedToLabel ?? "Sin asignar"}</span>
                    {item.unreadCount > 0 && (
                      <span className="ucount" aria-label={`${item.unreadCount} sin leer`}>{item.unreadCount}</span>
                    )}
                  </span>
                </span>
              </button>
            </div>
          );
        })}
        {!props.loading && props.visible.length === 0 && (
          <div className="empty">
            <p>{props.items.length === 0 ? "Todavía no hay conversaciones. Cuando un paciente escriba por WhatsApp, Instagram o Messenger aparecerá aquí." : "No hay conversaciones con estos filtros."}</p>
            {props.items.length > 0 && (
              <button type="button" className="btn" onClick={() => onFilters(EMPTY_FILTERS)}>
                Limpiar filtros
              </button>
            )}
          </div>
        )}
        {props.loading && props.items.length === 0 && (
          <div className="empty" role="status">
            <span className="spin" aria-hidden="true" />
            <p>Cargando conversaciones…</p>
          </div>
        )}
      </div>
    </section>
  );
}
