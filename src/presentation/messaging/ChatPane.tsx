"use client";

import Link from "next/link";
import { snoozeUntil } from "./ConversationList";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Select from "@/presentation/common/Select";
import { CHANNEL_META, type InboxConversation, type InboxMessage, type InboxStatus, type TeamMember, type WhatsAppTemplate } from "@/domain/messaging/entities";
import { firstMessageData, firstMessageTitle } from "@/lib/chat/firstMessages";
import { readableDateTime } from "@/lib/chileTime";
import { OUTBOUND_ATTACHMENT_RULES, formatRemaining, isReplyOverdue, validateOutboundAttachment } from "@/domain/messaging/inboxRules";
import ScheduledMessages from "./ScheduledMessages";
import MessageBubble from "./MessageBubble";
import { BackIcon, ChevronIcon, ClipIcon, ClockIcon, CloseIcon, LockIcon, PanelIcon, SendIcon, UserIcon } from "./icons";
import { dayLabel, dayOf, firstName, formatBytes, handleOf, initials, sinceLabel } from "./format";

type Props = {
  conversation: InboxConversation;
  messages: InboxMessage[];
  loading: boolean;
  team: TeamMember[];
  currentUserId: string;
  clinicLabel: string;
  now: number;
  replyTargetMinutes: number;
  demo: boolean;
  fichaOpen: boolean;
  templates: WhatsAppTemplate[] | null;
  templatesError: string | null;
  onLoadTemplates: () => void;
  onBack: () => void;
  onToggleFicha: () => void;
  onOpenFichaMobile: () => void;
  onStatus: (status: InboxStatus) => Promise<void>;
  onAssign: (userId: string | null) => Promise<void>;
  onAddNote: (text: string) => Promise<boolean>;
  onSendText: (text: string) => Promise<boolean>;
  /** D-183: destacar, archivar o marcar como spam. */
  onFlag?: (patch: { starred?: boolean; folder?: "inbox" | "archive" | "spam"; snoozedUntil?: string | null }) => void;
  onSendMedia: (file: File, caption: string) => Promise<boolean>;
  onSendTemplate: (template: WhatsAppTemplate, params: string[]) => Promise<boolean>;
  onSimulateInbound: () => void;
  onOpenFile: (url: string, mime?: string | null, name?: string | null) => void;
  /** 2.1 (b): copia un adjunto recibido a los documentos del paciente vinculado. */
  onSaveToRecord?: (message: InboxMessage, index: number) => void;
  /** 2.4: aviso sobre el envío (por ejemplo, cupo de WhatsApp completo). */
  notice?: import("react").ReactNode;
  onError: (message: string) => void;
};

const STATUS_BUTTONS: Array<[InboxStatus, string, string]> = [
  ["OPEN", "Abierta", "b-open"],
  ["PENDING", "Pendiente", "b-pend"],
  ["RESOLVED", "Resuelta", "b-res"],
];

function quickReplies(name: string, clinic: string) {
  return [
    ["Saludo", `Hola ${name}, gracias por escribir a ${clinic}. Te ayudo enseguida.`],
    ["Horario", "Atendemos de lunes a viernes de 8:00 a 19:00 y los sábados de 9:00 a 13:00."],
    ["Valores", "Te comparto los valores actualizados: consulta de especialidad [VALOR]. Atendemos Fonasa (libre elección) e Isapres en convenio."],
    ["Ubicación", `Estamos en [DIRECCIÓN DE ${clinic.toUpperCase()}]. Hay estacionamiento en el edificio.`],
  ];
}

function fillTemplate(body: string, params: string[]) {
  return body.replace(/\{\{(\d+)\}\}/g, (_all, index: string) => params[Number(index) - 1] || `[variable ${index}]`);
}

/** Nota interna: solo la ve el equipo, nunca se envía al contacto. */
function NotePanel({ onSave, onDone }: { onSave: Props["onAddNote"]; onDone: () => void }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => input.current?.focus({ preventScroll: true }), []);

  return (
    <form className="comp-panel note zs-in" onSubmit={async (event) => {
      event.preventDefault();
      if (saving || !text.trim()) return;
      setSaving(true);
      try {
        if (await onSave(text.trim())) {
          setText("");
          onDone();
        }
      } finally {
        setSaving(false);
      }
    }}>
      <span className="comp-panel-t"><LockIcon size={13} /> Nota interna · solo la ve el equipo</span>
      <label className="sr" htmlFor="note-draft">Nota visible para el equipo</label>
      <textarea id="note-draft" ref={input} value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} disabled={saving}
        placeholder="Ej.: prefiere que la llamen después de las 18:00" />
      <div className="row">
        <button type="button" className="btn" onClick={onDone} disabled={saving}>Cancelar</button>
        <button className="btn btn-p" disabled={saving || !text.trim()}>{saving ? "Guardando…" : "Guardar nota"}</button>
      </div>
    </form>
  );
}

/** Editor de las respuestas rápidas de la sede (D-183). */
function RepliesEditor({ initial, onClose, onSaved }: { initial: Array<{ title: string; text: string }>; onClose: () => void; onSaved: (items: Array<{ title: string; text: string }>) => void }) {
  const [items, setItems] = useState(initial.length ? initial : [{ title: "", text: "" }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="comp-panel zs-in">
      <span className="comp-panel-t">Respuestas rápidas de la sede · escribe «/» y el nombre para usarlas</span>
      {items.map((r, i) => (
        <div key={i} style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
          <input value={r.title} maxLength={40} placeholder="Nombre (ej. horario)" aria-label="Nombre de la respuesta" onChange={(e) => setItems((cur) => cur.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} style={{ width: 130, minHeight: 36, border: "1px solid var(--line)", borderRadius: 10, padding: "0 10px", background: "var(--surface)" }} />
          <textarea value={r.text} maxLength={1000} placeholder="Texto de la respuesta" aria-label="Texto de la respuesta" onChange={(e) => setItems((cur) => cur.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} style={{ minHeight: 36, flex: 1 }} />
          <button type="button" className="btn icon-b" aria-label="Quitar" onClick={() => setItems((cur) => cur.filter((_, j) => j !== i))}>
            <CloseIcon />
          </button>
        </div>
      ))}
      {error ? <span className="hint" style={{ color: "var(--danger-fg)" }}>{error}</span> : null}
      <div className="row">
        <button type="button" className="btn" style={{ marginRight: "auto" }} onClick={() => setItems((cur) => [...cur, { title: "", text: "" }])} disabled={items.length >= 40}>
          Agregar
        </button>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancelar</button>
        <button
          type="button"
          className="btn btn-p"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            const clean = items.map((x) => ({ title: x.title.trim(), text: x.text.trim() })).filter((x) => x.title && x.text);
            const res = await fetch("/api/chat-meta/quick-replies", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: clean }) }).catch(() => null);
            const j = res ? ((await res.json().catch(() => null)) as { ok?: boolean; error?: string; items?: Array<{ title: string; text: string }> } | null) : null;
            setBusy(false);
            if (!res?.ok || !j?.ok) return setError(j?.error || "No se pudieron guardar.");
            onSaved(j.items ?? clean);
            onClose();
          }}
        >
          {busy ? "Guardando…" : "Guardar"}
        </button>
      </div>
    </div>
  );
}

export default function ChatPane(props: Props) {
  const { conversation } = props;
  const channel = CHANNEL_META[conversation.channel];
  const isWa = conversation.channel === "WHATSAPP";
  const expiresAt = conversation.windowExpiresAt ? new Date(conversation.windowExpiresAt).getTime() : 0;
  // El chat del sitio no tiene ventana de 24 horas: la respuesta queda esperando en el botón del sitio.
  const isWeb = conversation.channel === "WEB";
  const windowOpen = isWeb || expiresAt > props.now;
  const first = firstName(conversation.contact.displayName);

  const [draft, setDraft] = useState("");
  const [quickOpen, setQuickOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // Respuestas rápidas guardadas de la sede (D-183); se suman a las de siempre.
  const [saved, setSaved] = useState<Array<{ title: string; text: string }>>([]);
  const [editingReplies, setEditingReplies] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  useEffect(() => {
    if (props.demo) return;
    fetch("/api/chat-meta/quick-replies", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; items?: Array<{ title: string; text: string }> }) => j.ok && j.items && setSaved(j.items))
      .catch(() => null);
  }, [props.demo]);

  const allReplies = useMemo(
    () => [...saved, ...quickReplies(first, props.clinicLabel).map(([title, text]) => ({ title, text }))],
    [saved, first, props.clinicLabel],
  );
  const slashOpen = draft.startsWith("/") && !draft.includes("\n");
  const slashQuery = slashOpen ? draft.slice(1).trim().toLowerCase() : "";
  const slashMatches = slashOpen ? allReplies.filter((r) => !slashQuery || r.title.toLowerCase().includes(slashQuery) || r.text.toLowerCase().includes(slashQuery)).slice(0, 8) : [];

  /** Descarga la conversación como texto (los mensajes cargados, con fecha y quién escribió). */
  const exportTranscript = () => {
    const lines = props.messages
      .filter((m) => m.direction !== "SYSTEM")
      .map((m) => `[${readableDateTime(m.createdAt)}] ${m.direction === "INBOUND" ? conversation.contact.displayName : m.senderLabel || "Equipo"}: ${m.text || (m.attachments.length ? "(archivo adjunto)" : "")}`);
    const header = `Conversación con ${conversation.contact.displayName} · ${CHANNEL_META[conversation.channel].label}`;
    const blob = new Blob([[header, "", ...lines, ""].join("\n")], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `conversacion-${conversation.contact.displayName.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const [extra, setExtra] = useState<"note" | "schedule" | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [templateKey, setTemplateKey] = useState("");
  const [params, setParams] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const messagesEnd = useRef<HTMLDivElement | null>(null);
  const assignRef = useRef<HTMLDivElement | null>(null);

  // Al cambiar de conversacion se limpia el compositor.
  useEffect(() => {
    setDraft("");
    setQuickOpen(false);
    setExtra(null);
    setAssignOpen(false);
    setPendingFile(null);
    setCaption("");
    setTemplateKey("");
  }, [conversation.id]);

  useEffect(() => {
    messagesEnd.current?.scrollIntoView({ block: "end" });
  }, [props.messages.length, conversation.id]);

  useEffect(() => {
    if (!assignOpen) return;
    const close = (event: MouseEvent) => {
      if (assignRef.current && !assignRef.current.contains(event.target as Node)) setAssignOpen(false);
    };
    const esc = (event: KeyboardEvent) => event.key === "Escape" && setAssignOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [assignOpen]);

  const expiredWa = isWa && !windowOpen;
  const toggleExtra = (value: "note" | "schedule") => setExtra((current) => (current === value ? null : value));
  const extraChips = (
    <>
      <button type="button" className="chip" aria-pressed={extra === "note"} onClick={() => toggleExtra("note")}>
        <LockIcon size={12} /> Nota interna
      </button>
      {!props.demo && (
        <button type="button" className="chip" aria-pressed={extra === "schedule"} onClick={() => toggleExtra("schedule")}>
          <ClockIcon size={12} /> Programar
        </button>
      )}
    </>
  );
  const { onLoadTemplates, templates } = props;
  useEffect(() => {
    if (expiredWa && templates === null) onLoadTemplates();
  }, [expiredWa, templates, onLoadTemplates]);

  const approved = useMemo(
    () => (props.templates ?? []).filter((item) => item.status === "APPROVED" && item.category !== "AUTHENTICATION"),
    [props.templates]
  );
  const selectedTemplate = approved.find((item) => `${item.name}|${item.language}` === templateKey) ?? approved[0] ?? null;
  // Qué dato pide cada espacio del texto: «Nombre» viene escrito.
  const asked = useMemo(() => (selectedTemplate ? firstMessageData(selectedTemplate.name, selectedTemplate.body, selectedTemplate.variableCount) : []), [selectedTemplate]);
  useEffect(() => {
    setParams(asked.map((label, index) => (label === "Nombre" || (index === 0 && label === "Dato 1") ? first : "")));
  }, [asked, first]);

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    const ok = await props.onSendText(text);
    setSending(false);
    if (ok) {
      setDraft("");
      setQuickOpen(false);
    }
  };

  const chooseFile = (file: File | null) => {
    if (!file) return;
    const check = validateOutboundAttachment(conversation.channel, file.type, file.size);
    if (!check.ok) {
      props.onError(check.message);
      return;
    }
    setPendingFile(file);
    setCaption(draft.trim());
  };

  const sendFile = async () => {
    if (!pendingFile || sending) return;
    setSending(true);
    const ok = await props.onSendMedia(pendingFile, caption.trim());
    setSending(false);
    if (ok) {
      setPendingFile(null);
      setCaption("");
      setDraft("");
    }
  };

  const sendTemplate = async () => {
    if (!selectedTemplate || sending) return;
    if (params.some((value) => !value.trim())) {
      props.onError(`Falta completar: ${asked.filter((_label, index) => !params[index]?.trim()).join(", ")}.`);
      return;
    }
    setSending(true);
    await props.onSendTemplate(selectedTemplate, params.map((value) => value.trim()));
    setSending(false);
  };

  const accept = Array.from(new Set(OUTBOUND_ATTACHMENT_RULES[conversation.channel].flatMap((rule) => rule.mimeTypes))).join(",");
  const assignee = props.team.find((member) => member.id === conversation.assignedToUserId);

  // Separadores por dia.
  let lastDay = "";

  return (
    <section className="pane p-chat" aria-label={`Conversación con ${conversation.contact.displayName}`}>
      <header className="chead">
        <div className="ch-id">
          <button type="button" className="btn icon-b only-mobile" aria-label="Volver a la lista" onClick={props.onBack}>
            <BackIcon />
          </button>
          <span className="av" aria-hidden="true">
            {initials(conversation.contact.displayName)}
            <span className="chb" style={{ background: channel.color }}>{channel.short}</span>
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="ch-name" data-pii>{conversation.contact.displayName}</div>
            <div className="ch-sub">
              <span>{channel.label}</span>
              <span aria-hidden="true">·</span>
              <span className="mono">{handleOf(conversation)}</span>
            </div>
          </div>
        </div>
        <div className="ch-actions">
          <div className="seg stseg" role="group" aria-label="Estado de la conversación">
            {STATUS_BUTTONS.map(([id, label, cls]) => (
              <button key={id} type="button" className={cls} aria-pressed={conversation.status === id} onClick={() => conversation.status !== id && void props.onStatus(id)}>
                {label}
              </button>
            ))}
          </div>
          <div className="menu-w" ref={assignRef}>
            <button type="button" className="btn" aria-haspopup="true" aria-expanded={assignOpen} onClick={() => setAssignOpen((open) => !open)}>
              <UserIcon />
              <span>{assignee?.name ?? conversation.assignedToLabel ?? "Asignar"}</span>
              <ChevronIcon />
            </button>
            {assignOpen && (
              <div className="menu" role="menu" aria-label="Asignar conversación">
                <div className="menu-t">Asignar a</div>
                {props.team.map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={conversation.assignedToUserId === member.id}
                    onClick={() => {
                      setAssignOpen(false);
                      if (conversation.assignedToUserId !== member.id) void props.onAssign(member.id);
                    }}
                  >
                    <span className="av mini" aria-hidden="true">{member.initials}</span>
                    <span>
                      <span>{member.name}{member.id === props.currentUserId ? " (tú)" : ""}</span>
                      <span className="sm">{member.role}</span>
                    </span>
                  </button>
                ))}
                {props.team.length === 0 && <div className="menu-t" style={{ textTransform: "none", letterSpacing: 0 }}>No hay personas con acceso a la bandeja.</div>}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAssignOpen(false);
                    if (conversation.assignedToUserId) void props.onAssign(null);
                  }}
                >
                  <span className="av mini" aria-hidden="true">–</span>
                  <span>Quitar asignación</span>
                </button>
              </div>
            )}
          </div>
          {props.onFlag ? (
            <>
              <button type="button" className="btn icon-b" aria-pressed={Boolean(conversation.starred)} aria-label={conversation.starred ? "Quitar de destacadas" : "Destacar"} title={conversation.starred ? "Quitar de destacadas" : "Destacar"} onClick={() => props.onFlag?.({ starred: !conversation.starred })}>
                <span aria-hidden="true" style={{ fontSize: 16, color: conversation.starred ? "#e8a020" : undefined }}>{conversation.starred ? "★" : "☆"}</span>
              </button>
              <div className="menu-w">
                <button type="button" className="btn icon-b" aria-label="Más acciones" title="Más acciones" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
                  <span aria-hidden="true">⋯</span>
                </button>
                {moreOpen && (
                  <div className="menu" role="menu" onMouseLeave={() => setMoreOpen(false)}>
                    {(conversation.folder ?? "inbox") !== "inbox" ? (
                      <button type="button" role="menuitem" onClick={() => (setMoreOpen(false), props.onFlag?.({ folder: "inbox" }))}>Devolver a la bandeja</button>
                    ) : null}
                    <button type="button" role="menuitem" onClick={() => (setMoreOpen(false), props.onFlag?.({ snoozedUntil: snoozeUntil(1) }))}>Posponer 1 hora</button>
                    <button type="button" role="menuitem" onClick={() => (setMoreOpen(false), props.onFlag?.({ snoozedUntil: snoozeUntil("tomorrow") }))}>Posponer hasta mañana 9:00</button>
                    <button type="button" role="menuitem" onClick={() => (setMoreOpen(false), props.onFlag?.({ snoozedUntil: snoozeUntil(7 * 24) }))}>Posponer 1 semana</button>
                    {conversation.snoozedUntil ? (
                      <button type="button" role="menuitem" onClick={() => (setMoreOpen(false), props.onFlag?.({ snoozedUntil: null }))}>Quitar posposición</button>
                    ) : null}
                    {conversation.folder !== "archive" ? (
                      <button type="button" role="menuitem" onClick={() => (setMoreOpen(false), props.onFlag?.({ folder: "archive" }))}>Archivar</button>
                    ) : null}
                    {conversation.folder !== "spam" ? (
                      <button type="button" role="menuitem" onClick={() => (setMoreOpen(false), props.onFlag?.({ folder: "spam" }))}>Marcar como no deseado</button>
                    ) : null}
                    <button type="button" role="menuitem" onClick={() => (setMoreOpen(false), exportTranscript())}>Exportar conversación (.txt)</button>
                  </div>
                )}
              </div>
            </>
          ) : null}
          <button type="button" className="btn hide-mobile" aria-pressed={props.fichaOpen} onClick={props.onToggleFicha}>
            <PanelIcon />
            Ficha
          </button>
          <button type="button" className="btn only-mobile" onClick={props.onOpenFichaMobile}>
            Ver ficha
          </button>
        </div>
      </header>
      {props.notice}

      {isWa && windowOpen && (
        <div className="win" role="status">
          <ClockIcon />
          <span>
            Puedes escribirle libremente durante <b>{formatRemaining(expiresAt - props.now)}</b>. Después, WhatsApp pide usar un mensaje aprobado.
          </span>
        </div>
      )}

      <div className="msgs" aria-live="polite">
        {props.loading && props.messages.length === 0 && (
          <div className="mrow center">
            <span className="msys">Cargando mensajes…</span>
          </div>
        )}
        {props.messages.map((message) => {
          const day = dayOf(message.createdAt);
          const showDay = day !== lastDay;
          lastDay = day;
          return (
            <Fragment key={message.id}>
              {showDay && (
                <div className="mrow center">
                  <span className="mday">{dayLabel(message.createdAt, new Date(props.now))}</span>
                </div>
              )}
              <MessageBubble message={message} conversation={conversation} onOpenFile={props.onOpenFile} onSaveToRecord={props.onSaveToRecord} onRetry={windowOpen ? (m) => void props.onSendText(m.text) : undefined} />
            </Fragment>
          );
        })}
        <div ref={messagesEnd} />
      </div>

      <div className="composer">
        {isReplyOverdue(conversation, props.replyTargetMinutes, props.now) && (
            <p className="expired" role="note">Lleva más de {props.replyTargetMinutes} minutos esperando respuesta.</p>
          )}
        {extra === "note" && <NotePanel key={conversation.id} onSave={props.onAddNote} onDone={() => setExtra(null)} />}
        {extra === "schedule" && !props.demo && <ScheduledMessages key={`scheduled-${conversation.id}`} conversationId={conversation.id} onClose={() => setExtra(null)} />}
        {expiredWa && (
          <>
            <div className="expired" role="note">
              <LockIcon />
              <span>
                <b>Pasaron más de 24 horas desde su último mensaje.</b>
                Escribió {sinceLabel(conversation.lastInboundAt, new Date(props.now))}. Mientras no responda, WhatsApp solo deja enviarle un texto aprobado.
              </span>
            </div>
            {props.templatesError ? (
              <div className="alert err" role="alert">
                <span>{props.templatesError}</span>
              </div>
            ) : props.templates === null ? (
              <span className="hint">Cargando tus textos…</span>
            ) : approved.length === 0 ? (
              <div className="alert warn">
                <span>
                  Todavía no tienes textos aprobados. <Link href="/configuracion/respuestas" className="font-semibold underline">Agregar uno</Link>
                </span>
              </div>
            ) : (
              <>
                <div className="tplpick">
                  <div className="field zsel">
                    <span id="tpl-pick-l">¿Qué le envías?</span>
                    <Select
                      ariaLabel="Texto para enviar"
                      value={selectedTemplate ? `${selectedTemplate.name}|${selectedTemplate.language}` : ""}
                      onChange={setTemplateKey}
                      options={approved.map((item) => ({
                        value: `${item.name}|${item.language}`,
                        label: firstMessageTitle(item.name),
                        hint: item.category === "MARKETING" ? "Promoción" : undefined,
                      }))}
                    />
                  </div>
                  <button type="button" className="btn btn-p btn-l" onClick={sendTemplate} disabled={sending || !selectedTemplate}>
                    <SendIcon />
                    Enviar
                  </button>
                </div>
                {selectedTemplate && selectedTemplate.variableCount > 0 && (
                  <div className="tplvars">
                    {params.map((value, index) => (
                      <label key={index} className="field">
                        <span>{asked[index] ?? `Dato ${index + 1}`}</span>
                        <input
                          value={value}
                          onChange={(event) => setParams((current) => current.map((item, i) => (i === index ? event.target.value : item)))}
                          maxLength={200}
                        />
                      </label>
                    ))}
                  </div>
                )}
                {selectedTemplate && (
                  <div className="tplprev">
                    <small>Así le llega</small>
                    {fillTemplate(selectedTemplate.body, params)}
                  </div>
                )}
              </>
            )}
            <div className="comp-row disabled-box">
              <label className="sr" htmlFor="draft-off">Mensaje libre (deshabilitado)</label>
              <textarea id="draft-off" disabled placeholder="El texto libre se habilita cuando el paciente responda" />
            </div>
          </>
        )}

        {!isWa && !windowOpen && (
          <div className="expired" role="note">
            <LockIcon />
            <span>
              <b>Pasaron más de 24 horas desde el último mensaje.</b>
              {channel.label} solo permite responder dentro de las 24 horas siguientes al último mensaje del contacto ({sinceLabel(conversation.lastInboundAt, new Date(props.now))}).
              Cuando vuelva a escribir podrás responder.
            </span>
          </div>
        )}

        {windowOpen && (
          <>
            {quickOpen && (
              <div className="quick" role="group" aria-label="Respuestas rápidas">
                {quickReplies(first, props.clinicLabel).map(([label, text]) => (
                  <button
                    key={label}
                    type="button"
                    className="chip"
                    onClick={() => {
                      setDraft(text);
                      setQuickOpen(false);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {pendingFile && (
              <div className="pending-file">
                <ClipIcon />
                <span style={{ minWidth: 0 }}>
                  <b style={{ display: "block", overflowWrap: "anywhere" }}>{pendingFile.name}</b>
                  <span className="hint">{formatBytes(pendingFile.size)}</span>
                </span>
                {!pendingFile.type.startsWith("audio/") && (
                  <>
                    <label className="sr" htmlFor="caption">Texto que acompaña al archivo</label>
                    <input id="caption" placeholder="Agrega un texto (opcional)" value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={1024} />
                  </>
                )}
                <button type="button" className="btn btn-p" onClick={sendFile} disabled={sending}>
                  {sending ? "Enviando…" : "Enviar archivo"}
                </button>
                <button type="button" className="btn icon-b" aria-label="Quitar archivo" onClick={() => setPendingFile(null)}>
                  <CloseIcon />
                </button>
              </div>
            )}
            {slashOpen ? (
              <div className="quick-slash" role="listbox" aria-label="Respuestas rápidas">
                {slashMatches.length ? (
                  slashMatches.map((r, i) => (
                    <button
                      key={`${r.title}-${i}`}
                      type="button"
                      role="option"
                      aria-selected={i === slashIndex}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setDraft(r.text);
                        setSlashIndex(0);
                      }}
                    >
                      <b>/{r.title}</b>
                      <span>{r.text}</span>
                    </button>
                  ))
                ) : (
                  <span className="hint" style={{ padding: "6px 10px" }}>Ninguna respuesta con ese nombre.</span>
                )}
                {!props.demo ? (
                  <button type="button" className="edit" onMouseDown={(e) => e.preventDefault()} onClick={() => setEditingReplies(true)}>
                    Editar respuestas rápidas
                  </button>
                ) : null}
              </div>
            ) : null}
            {editingReplies ? <RepliesEditor initial={saved} onClose={() => setEditingReplies(false)} onSaved={setSaved} /> : null}
            <div className="comp-row">
              <input
                ref={fileInput}
                type="file"
                hidden
                accept={accept}
                onChange={(event) => {
                  chooseFile(event.target.files?.[0] ?? null);
                  event.target.value = "";
                }}
              />
              {!isWeb && (
                <button type="button" className="btn icon-b btn-l" style={{ width: 44 }} aria-label="Adjuntar archivo" onClick={() => fileInput.current?.click()}>
                  <ClipIcon />
                </button>
              )}
              <label className="sr" htmlFor="draft">Escribe una respuesta</label>
              <textarea
                id="draft"
                placeholder={`Responder a ${first} por ${channel.label}`}
                value={draft}
                maxLength={4096}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  // «/» abre las respuestas rápidas: flechas para elegir, Enter para usar, Esc para cerrar.
                  if (slashOpen && slashMatches.length) {
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault();
                      setSlashIndex((i) => (i + (event.key === "ArrowDown" ? 1 : -1) + slashMatches.length) % slashMatches.length);
                      return;
                    }
                    if (event.key === "Enter" || event.key === "Tab") {
                      event.preventDefault();
                      setDraft(slashMatches[Math.min(slashIndex, slashMatches.length - 1)].text);
                      setSlashIndex(0);
                      return;
                    }
                  }
                  if (slashOpen && event.key === "Escape") {
                    event.preventDefault();
                    setDraft("");
                    return;
                  }
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
              />
              <button type="button" className="btn btn-p btn-l" disabled={!draft.trim() || sending} onClick={() => void send()}>
                <SendIcon />
                <span className="hide-mobile">Enviar</span>
                <span className="sr">Enviar mensaje</span>
              </button>
            </div>
            <div className="comp-tools">
              <span className="grp">
                <button type="button" className="chip" aria-pressed={quickOpen} onClick={() => setQuickOpen((open) => !open)}>
                  Respuestas rápidas
                </button>
                {extraChips}
                {props.demo && (
                  <button type="button" className="chip" onClick={props.onSimulateInbound} title="Solo prototipo">
                    Simular respuesta del contacto
                  </button>
                )}
              </span>
              <span className="hint hide-mobile">Enter envía · Shift + Enter agrega una línea</span>
            </div>
          </>
        )}
        {!windowOpen && (
          <div className="comp-tools">
            <span className="grp">
              {extraChips}
              {props.demo && (
                <button type="button" className="chip" onClick={props.onSimulateInbound} title="Solo prototipo">
                  Simular respuesta del contacto
                </button>
              )}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
