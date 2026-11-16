"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Info, MessageSquareText, Search, SendHorizontal } from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  SidePanel,
  SkeletonRows,
  Textarea,
  cn,
  useToast,
} from "@/presentation/ui";

type MetaChannel = "WHATSAPP" | "INSTAGRAM" | "MESSENGER";
type MetaConversationStatus = "OPEN" | "PENDING" | "RESOLVED";

type MetaConversation = {
  id: string;
  channel: MetaChannel;
  status: MetaConversationStatus;
  unreadCount: number;
  lastMessageText: string | null;
  lastMessageAt: string | null;
  assignedToUserId: string | null;
  assignedToLabel: string | null;
  contact: {
    externalUserId: string;
    displayName: string;
    phone: string | null;
    username: string | null;
    avatarUrl: string | null;
    notes: string | null;
  };
};

type MetaMessage = {
  id: string;
  conversationId: string;
  channel: MetaChannel;
  direction: "INBOUND" | "OUTBOUND";
  senderType: "CONTACT" | "USER" | "SYSTEM";
  senderUserId: string | null;
  senderLabel: string;
  text: string;
  status: "RECEIVED" | "QUEUED" | "SENT" | "DELIVERED" | "FAILED";
  createdAt: string;
};

type Summary = { total: number; whatsapp: number; instagram: number; messenger: number; unread: number };

const CHANNEL_LABEL: Record<MetaChannel, string> = { WHATSAPP: "WhatsApp", INSTAGRAM: "Instagram", MESSENGER: "Messenger" };
const STATUS: Record<MetaConversationStatus, { label: string; tone: "accent" | "warning" | "success" }> = {
  OPEN: { label: "Abierta", tone: "accent" },
  PENDING: { label: "Pendiente", tone: "warning" },
  RESOLVED: { label: "Resuelta", tone: "success" },
};
type Filter = "todas" | "whatsapp" | "social" | "noleidas";

const time = (iso: string) => new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", timeZone: "America/Santiago" }).format(new Date(iso));
function shortWhen(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const key = (x: Date) => x.toLocaleDateString("es-CL", { timeZone: "America/Santiago" });
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (key(d) === key(today)) return time(iso);
  if (key(d) === key(yesterday)) return "Ayer";
  return new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", timeZone: "America/Santiago" }).format(d);
}
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long" });

/**
 * Mensajes de pacientes por WhatsApp, Instagram y Messenger (rediseño, sesión 5).
 * Misma API que antes (/api/chat-meta/*). Si la carga inicial falla, no se sigue consultando
 * cada 4 segundos: se muestra el error con "Reintentar".
 */
export default function Mensajes() {
  const toast = useToast();
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [conversations, setConversations] = useState<MetaConversation[]>([]);
  const [summary, setSummary] = useState<Summary>({ total: 0, whatsapp: 0, instagram: 0, messenger: 0, unread: 0 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileChat, setMobileChat] = useState(false);
  const [messages, setMessages] = useState<MetaMessage[]>([]);
  const [messagesStatus, setMessagesStatus] = useState<"idle" | "loading" | "error" | "ready">("idle");
  const [conversation, setConversation] = useState<MetaConversation | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("todas");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = useCallback(async (silent = false) => {
    if (!silent) setStatus("loading");
    try {
      const res = await fetch("/api/chat-meta/conversations", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudieron cargar las conversaciones.");
      const items: MetaConversation[] = data.items ?? [];
      setConversations(items);
      setSummary(data.summary ?? { total: items.length, whatsapp: 0, instagram: 0, messenger: 0, unread: 0 });
      setSelectedId((cur) => (cur && items.some((i) => i.id === cur) ? cur : items[0]?.id ?? null));
      setStatus("ready");
    } catch (e) {
      if (!silent) {
        // El detalle técnico (p. ej. falta de configuración) va a la consola, no a la pantalla.
        console.error("[mensajes]", e instanceof Error ? e.message : e);
        setStatus("error");
      }
    }
  }, []);

  const loadMessages = useCallback(async (id: string, silent = false) => {
    if (!silent) setMessagesStatus("loading");
    try {
      const res = await fetch(`/api/chat-meta/messages?conversationId=${encodeURIComponent(id)}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error();
      setMessages(data.items ?? []);
      setCurrentUserId(data.currentUserId ?? null);
      setConversation(data.conversation ?? null);
      setMessagesStatus("ready");
    } catch {
      if (!silent) setMessagesStatus("error");
    }
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      setConversation(null);
      setMessagesStatus("idle");
      return;
    }
    void loadMessages(selectedId);
  }, [selectedId, loadMessages]);

  // Actualizar cada 4 s solo mientras todo funciona y la pestaña está visible.
  useEffect(() => {
    if (status !== "ready") return;
    const t = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void loadConversations(true);
      if (selectedId) void loadMessages(selectedId, true);
    }, 4000);
    return () => window.clearInterval(t);
  }, [status, selectedId, loadConversations, loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, selectedId]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === "whatsapp" && c.channel !== "WHATSAPP") return false;
      if (filter === "social" && c.channel === "WHATSAPP") return false;
      if (filter === "noleidas" && c.unreadCount === 0) return false;
      if (!q) return true;
      return [c.contact.displayName, c.contact.phone ?? "", c.contact.username ?? "", CHANNEL_LABEL[c.channel], c.lastMessageText ?? ""].join(" ").toLowerCase().includes(q);
    });
  }, [conversations, search, filter]);

  const active = conversation ?? conversations.find((c) => c.id === selectedId) ?? null;

  const send = async () => {
    const text = draft.trim();
    if (!active || !text) return;
    setSending(true);
    try {
      const res = await fetch("/api/chat-meta/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: active.id, text }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data.item) throw new Error(data?.error ?? "No se pudo enviar el mensaje.");
      setMessages((m) => [...m, data.item]);
      setDraft("");
      void loadConversations(true);
    } catch (e) {
      toast({ tone: "error", message: `${e instanceof Error ? e.message : "No se pudo enviar el mensaje."} Tu texto sigue en la caja.`, durationMs: 7000 });
    } finally {
      setSending(false);
    }
  };

  if (status === "error") {
    return (
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4">
        <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Mensajes</h1>
        <Card>
          <ErrorState
            title="No pudimos abrir los mensajes"
            description="Puede ser la conexión con WhatsApp, Instagram o Messenger. Los mensajes no se pierden: prueba de nuevo en unos minutos. Si sigue igual, avisa al administrador."
            onRetry={() => void loadConversations()}
          />
        </Card>
      </div>
    );
  }

  const grouped: { day: string; items: MetaMessage[] }[] = [];
  messages.forEach((m) => {
    const d = dayKey(m.createdAt);
    const last = grouped[grouped.length - 1];
    if (last && last.day === d) last.items.push(m);
    else grouped.push({ day: d, items: [m] });
  });

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4">
      <header>
        <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Mensajes</h1>
        <p className="mt-3 max-w-[640px] font-display text-[17px] font-medium leading-relaxed text-slate-600 max-sm:text-[15.5px]">WhatsApp, Instagram y Messenger de pacientes e interesados, en un solo lugar.</p>
      </header>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" aria-label="Filtrar conversaciones">
        <Chip label="Todas" count={status === "ready" ? summary.total : undefined} selected={filter === "todas"} onClick={() => setFilter("todas")} />
        <Chip label="Sin leer" count={status === "ready" ? summary.unread : undefined} selected={filter === "noleidas"} onClick={() => setFilter("noleidas")} />
        <Chip label="WhatsApp" count={status === "ready" ? summary.whatsapp : undefined} selected={filter === "whatsapp"} onClick={() => setFilter("whatsapp")} />
        <Chip label="Instagram y Messenger" count={status === "ready" ? summary.instagram + summary.messenger : undefined} selected={filter === "social"} onClick={() => setFilter("social")} />
      </div>

      <Card padded={false} className="grid h-[calc(100dvh-260px)] min-h-[480px] overflow-hidden md:grid-cols-[320px_1fr]">
        {/* Lista de conversaciones */}
        <div className={cn("flex min-h-0 flex-col border-line md:border-r", mobileChat ? "hidden md:flex" : "flex")}>
          <div className="border-b border-line p-3">
            <Input icon={Search} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre, teléfono o texto" aria-label="Buscar conversación" />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {status === "loading" ? (
              <div className="p-4"><SkeletonRows rows={5} label="Cargando conversaciones" /></div>
            ) : visible.length === 0 ? (
              <EmptyState
                compact
                icon={MessageSquareText}
                title={conversations.length === 0 ? "Todavía no hay conversaciones" : "Nada con ese filtro"}
                description={conversations.length === 0 ? "Cuando un paciente escriba por WhatsApp, Instagram o Messenger, aparece aquí." : "Prueba con otro filtro o búsqueda."}
              />
            ) : (
              <ul className="divide-y divide-line">
                {visible.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(c.id);
                        setMobileChat(true);
                      }}
                      aria-current={c.id === selectedId ? "true" : undefined}
                      className={cn("flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2", c.id === selectedId && "bg-accent-soft/60")}
                    >
                      <Avatar name={c.contact.displayName || c.contact.phone || "?"} src={c.contact.avatarUrl} size={40} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className={cn("truncate text-sm text-ink", c.unreadCount ? "font-semibold" : "font-medium")}>{c.contact.displayName || c.contact.phone || "Sin nombre"}</span>
                          <span className="ml-auto shrink-0 text-xs text-ink-3">{shortWhen(c.lastMessageAt)}</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2">
                          <span className="truncate text-sm text-ink-2">{c.lastMessageText ?? "Sin mensajes"}</span>
                          {c.unreadCount ? <span className="ml-auto shrink-0 rounded-full bg-accent-strong px-1.5 text-xs font-semibold text-white dark:text-canvas">{c.unreadCount}</span> : null}
                        </div>
                        <span className="mt-1 inline-block text-xs text-ink-3">{CHANNEL_LABEL[c.channel]}</span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Conversación */}
        <div className={cn("min-h-0 flex-col", mobileChat ? "flex" : "hidden md:flex")}>
          {!active ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <EmptyState icon={MessageSquareText} title="Elige una conversación" description="Toca un contacto de la lista para leer y responder." />
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 border-b border-line px-4 py-3">
                <IconButton icon={ArrowLeft} label="Volver a la lista" size="sm" className="md:hidden" onClick={() => setMobileChat(false)} />
                <Avatar name={active.contact.displayName || active.contact.phone || "?"} src={active.contact.avatarUrl} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-ink">{active.contact.displayName || active.contact.phone || "Sin nombre"}</div>
                  <div className="truncate text-xs text-ink-2">{CHANNEL_LABEL[active.channel]}{active.contact.phone ? ` · ${active.contact.phone}` : ""}</div>
                </div>
                <Badge tone={STATUS[active.status].tone}>{STATUS[active.status].label}</Badge>
                <IconButton icon={Info} label="Datos del contacto" size="sm" onClick={() => setContactOpen(true)} />
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto bg-canvas/50 px-4 py-4">
                {messagesStatus === "loading" ? (
                  <SkeletonRows rows={4} label="Cargando mensajes" />
                ) : messagesStatus === "error" ? (
                  <ErrorState compact title="No pudimos cargar esta conversación" onRetry={() => selectedId && void loadMessages(selectedId)} />
                ) : messages.length === 0 ? (
                  <EmptyState compact title="Sin mensajes todavía" description="Escribe el primero abajo." />
                ) : (
                  <div className="flex flex-col gap-2">
                    {grouped.map((g) => (
                      <div key={g.day} className="flex flex-col gap-2">
                        <p className="my-2 text-center text-xs capitalize text-ink-3">{g.day}</p>
                        {g.items.map((m) => {
                          const mine = m.direction === "OUTBOUND";
                          return (
                            <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                              <div className={cn("max-w-[78%] rounded-2xl px-3.5 py-2 text-sm shadow-card", mine ? "rounded-br-md bg-accent-strong text-white dark:text-canvas" : "rounded-bl-md bg-surface text-ink")}>
                                {mine && m.senderUserId !== currentUserId ? <p className="mb-0.5 text-xs opacity-80">{m.senderLabel}</p> : null}
                                <p className="whitespace-pre-wrap break-words">{m.text}</p>
                                <p className={cn("mt-1 text-right text-[11px]", mine ? "opacity-80" : "text-ink-3")}>
                                  {time(m.createdAt)}
                                  {m.status === "FAILED" ? " · No se envió" : m.status === "QUEUED" ? " · Enviando" : ""}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                    <div ref={endRef} />
                  </div>
                )}
              </div>
              <form
                className="flex items-end gap-2 border-t border-line p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send();
                }}
              >
                <Textarea
                  rows={1}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  placeholder="Escribe una respuesta (Enter envía, Shift+Enter baja de línea)"
                  aria-label="Respuesta"
                  className="max-h-40 min-h-[44px] flex-1 resize-none"
                />
                <Button type="submit" icon={SendHorizontal} loading={sending} disabled={!draft.trim()}>Enviar</Button>
              </form>
            </>
          )}
        </div>
      </Card>

      <SidePanel open={contactOpen && Boolean(active)} onClose={() => setContactOpen(false)} title="Datos del contacto" description={active ? CHANNEL_LABEL[active.channel] : undefined}>
        {active ? (
          <dl className="grid gap-4 text-sm">
            {[
              ["Nombre", active.contact.displayName],
              ["Teléfono o ID", active.contact.phone ?? active.contact.externalUserId],
              ["Usuario", active.contact.username ? `@${active.contact.username}` : null],
              ["Estado", STATUS[active.status].label],
              ["Asignada a", active.assignedToLabel],
              ["Notas", active.contact.notes],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt className="text-ink-3">{k}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-ink">{v || <span className="text-ink-3">Sin dato</span>}</dd>
              </div>
            ))}
            <Button variant="secondary" onClick={() => window.location.assign("/interesados")}>Ver en Interesados</Button>
          </dl>
        ) : null}
      </SidePanel>
    </div>
  );
}
