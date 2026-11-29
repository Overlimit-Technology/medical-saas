"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Select from "@/presentation/common/Select";
import { CHANNEL_META, type InboxConversation, type InboxMessage, type InboxStatus, type TeamMember, type WhatsAppTemplate } from "@/domain/messaging/entities";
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
  onSendMedia: (file: File, caption: string) => Promise<boolean>;
  onSendTemplate: (template: WhatsAppTemplate, params: string[]) => Promise<boolean>;
  onSimulateInbound: () => void;
  onOpenFile: (url: string) => void;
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

function InternalNoteForm({ onSave }: { onSave: Props["onAddNote"] }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  return (
    <details className="mb-2">
      <summary className="cursor-pointer text-sm">Nota interna</summary>
      <form className="mt-2 flex flex-wrap gap-2" onSubmit={async (event) => {
        event.preventDefault();
        if (saving || !text.trim()) return;
        setSaving(true);
        try {
          if (await onSave(text.trim())) setText("");
        } finally {
          setSaving(false);
        }
      }}>
        <textarea aria-label="Nota visible para el equipo" className="min-w-48 flex-1 rounded-lg border bg-transparent p-2" value={text}
          onChange={(event) => setText(event.target.value)} maxLength={2000} disabled={saving} />
        <button className="rounded-full border px-3 py-1 text-sm" disabled={saving || !text.trim()}>Guardar nota</button>
      </form>
    </details>
  );
}

export default function ChatPane(props: Props) {
  const { conversation } = props;
  const channel = CHANNEL_META[conversation.channel];
  const isWa = conversation.channel === "WHATSAPP";
  const expiresAt = conversation.windowExpiresAt ? new Date(conversation.windowExpiresAt).getTime() : 0;
  const windowOpen = expiresAt > props.now;
  const first = firstName(conversation.contact.displayName);

  const [draft, setDraft] = useState("");
  const [quickOpen, setQuickOpen] = useState(false);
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
  const { onLoadTemplates, templates } = props;
  useEffect(() => {
    if (expiredWa && templates === null) onLoadTemplates();
  }, [expiredWa, templates, onLoadTemplates]);

  const approved = useMemo(
    () => (props.templates ?? []).filter((item) => item.status === "APPROVED" && item.category !== "AUTHENTICATION"),
    [props.templates]
  );
  const selectedTemplate = approved.find((item) => `${item.name}|${item.language}` === templateKey) ?? approved[0] ?? null;
  useEffect(() => {
    if (!selectedTemplate) return;
    setParams((current) =>
      Array.from({ length: selectedTemplate.variableCount }, (_value, index) => current[index] ?? (index === 0 ? first : ""))
    );
  }, [selectedTemplate, first]);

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
      props.onError(`Completa las ${selectedTemplate.variableCount} variables de la plantilla.`);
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
            <div className="ch-name">{conversation.contact.displayName}</div>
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
          <button type="button" className="btn hide-mobile" aria-pressed={props.fichaOpen} onClick={props.onToggleFicha}>
            <PanelIcon />
            Ficha
          </button>
          <button type="button" className="btn only-mobile" onClick={props.onOpenFichaMobile}>
            Ver ficha
          </button>
        </div>
      </header>

      {isWa && windowOpen && (
        <div className="win" role="status">
          <ClockIcon />
          <span>
            Ventana de 24 h abierta: puedes responder libremente durante <b>{formatRemaining(expiresAt - props.now)}</b>.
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
              <MessageBubble message={message} conversation={conversation} onOpenFile={props.onOpenFile} />
            </Fragment>
          );
        })}
        <div ref={messagesEnd} />
      </div>

      <div className="composer">
        {isReplyOverdue(conversation, props.replyTargetMinutes, props.now) && (
            <p className="expired" role="note">Esta conversación superó el plazo de respuesta de {props.replyTargetMinutes} minutos.</p>
          )}
        <InternalNoteForm key={conversation.id} onSave={props.onAddNote} />
        {!props.demo && <ScheduledMessages key={`scheduled-${conversation.id}`} conversationId={conversation.id} />}
        {expiredWa && (
          <>
            <div className="expired" role="note">
              <LockIcon />
              <span>
                <b>La ventana de 24 horas de WhatsApp está cerrada.</b>
                El último mensaje del paciente fue {sinceLabel(conversation.lastInboundAt, new Date(props.now))}. Para volver a escribirle, envía una plantilla aprobada. Cuando
                responda, la ventana se abre otra vez.
              </span>
            </div>
            {props.templatesError ? (
              <div className="alert err" role="alert">
                <span>{props.templatesError}</span>
              </div>
            ) : props.templates === null ? (
              <span className="hint">Cargando plantillas aprobadas…</span>
            ) : approved.length === 0 ? (
              <div className="alert warn">
                <span>No hay plantillas aprobadas. Créalas en Configuración &gt; CRM &gt; Plantillas de WhatsApp.</span>
              </div>
            ) : (
              <>
                <div className="tplpick">
                  <div className="field zsel">
                    <span id="tpl-pick-l">Plantilla aprobada</span>
                    <Select
                      ariaLabel="Plantilla aprobada"
                      value={selectedTemplate ? `${selectedTemplate.name}|${selectedTemplate.language}` : ""}
                      onChange={setTemplateKey}
                      options={approved.map((item) => ({
                        value: `${item.name}|${item.language}`,
                        label: `${item.name} · ${item.category === "MARKETING" ? "Marketing" : "Utilidad"}`,
                      }))}
                    />
                  </div>
                  <button type="button" className="btn btn-p btn-l" onClick={sendTemplate} disabled={sending || !selectedTemplate}>
                    <SendIcon />
                    Enviar plantilla
                  </button>
                </div>
                {selectedTemplate && selectedTemplate.variableCount > 0 && (
                  <div className="tplvars">
                    {params.map((value, index) => (
                      <label key={index} className="field">
                        <span>Variable {`{{${index + 1}}}`}</span>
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
                    <small>Vista previa</small>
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
              <button type="button" className="btn icon-b btn-l" style={{ width: 44 }} aria-label="Adjuntar archivo" onClick={() => fileInput.current?.click()}>
                <ClipIcon />
              </button>
              <label className="sr" htmlFor="draft">Escribe una respuesta</label>
              <textarea
                id="draft"
                placeholder={`Responder a ${first} por ${channel.label}`}
                value={draft}
                maxLength={4096}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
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
        {!windowOpen && props.demo && (
          <div className="comp-tools">
            <button type="button" className="chip" onClick={props.onSimulateInbound} title="Solo prototipo">
              Simular respuesta del contacto
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
