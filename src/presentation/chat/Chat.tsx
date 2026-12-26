"use client";

import { useState } from "react";
import { Archive, ArrowLeft, LogOut, Pencil, Plus, Users } from "lucide-react";
import { useConfirm } from "@/presentation/common/dialogs";
import GroupDialog from "./GroupDialog";
import { AudioMessage, AudioRecorder } from "./AudioNote";
import { isAudioType } from "@/lib/chat/audio";
import { MentionComposer, withMentions } from "./MentionComposer";
import { useFileViewer } from "@/presentation/common/useFileViewer";
import {
  useChatViewModel,
  getDisplayName,
  getContactSubtitle,
  getContactLastMessagePreview,
  getInitials,
  formatFileSize,
  isImageType,
  formatMessageTime,
  formatMessageDayLabel,
  formatContactActivity,
  initialsOf,
  GROUP_PREFIX,
  type ChatGroup,
  type Contact,
} from "./ChatViewModel";

/* ── Inline SVG icons ── */

function PaperclipIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 002.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 008.486 8.486L20.5 13" />
    </svg>
  );
}

function FileIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" strokeLinecap="round" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
      <path d="M21 3 10 14" strokeLinecap="round" strokeLinejoin="round" />
      <path d="m21 3-7 18-4-7-7-4 18-7Z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ContactAvatar({
  contact,
  selected = false,
  className = "h-12 w-12 rounded-[18px] text-sm",
}: {
  contact: Contact;
  selected?: boolean;
  className?: string;
}) {
  if (contact.image) {
    return (
      <img
        src={contact.image}
        alt={getDisplayName(contact)}
        className={`${className} object-cover`}
      />
    );
  }
  return (
    <div
      className={`flex items-center justify-center font-semibold ${
        selected
          ? "bg-[linear-gradient(135deg,#f8fafc,#e2e8f0)] text-ink"
          : "bg-[linear-gradient(135deg,#dbeafe,#eff6ff)] text-accent-strong"
      } ${className}`}
    >
      {getInitials(contact)}
    </div>
  );
}

/* ── Main component ── */

function GroupAvatar({ name, className = "h-12 w-12 rounded-[18px] text-sm" }: { name: string; className?: string }) {
  return (
    <div className={`flex items-center justify-center bg-[linear-gradient(135deg,#ede9fe,#f5f3ff)] font-semibold text-[#6d28d9] ${className}`} aria-hidden>
      {initialsOf(name) || <Users className="h-5 w-5" />}
    </div>
  );
}

export default function Chat() {
  const { state, actions, refs } = useChatViewModel();
  const confirm = useConfirm();
  const files = useFileViewer("Archivo del chat");
  const [groupDialog, setGroupDialog] = useState<{ open: boolean; group: ChatGroup | null }>({ open: false, group: null });
  const group = state.selectedGroup;
  // Integrantes que se pueden mencionar con @ (sin uno mismo). En conversaciones de a dos no hay menciones.
  const mentionable = group ? group.memberIds.map((id, i) => ({ id, name: group.memberNames[i] ?? "" })).filter((m) => m.id !== state.currentUserId && m.name) : [];
  const active = Boolean(state.selectedContact || group);
  // En el celular se ve una cosa a la vez: la lista o la conversación que se abrió.
  const [reading, setReading] = useState(false);
  const open = (id: string) => {
    actions.setSelectedId(id);
    setReading(true);
  };

  const leave = async (g: ChatGroup) => {
    const yes = await confirm({ title: `¿Salir de «${g.name}»?`, message: "Dejarás de ver sus mensajes. Para volver, alguien que lo administre debe agregarte.", confirmLabel: "Salir", tone: "danger" });
    if (yes) await actions.leaveGroup(g.id);
  };
  const archive = async (g: ChatGroup) => {
    const yes = await confirm({ title: `¿Archivar «${g.name}»?`, message: "El grupo desaparece para todos sus integrantes. Los mensajes no se borran.", confirmLabel: "Archivar", tone: "danger" });
    if (yes) await actions.leaveGroup(g.id, true);
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {state.error && (
        <div className="mb-4 rounded-[24px] border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
          {state.error}
        </div>
      )}

      <div className="grid h-full min-h-0 flex-1 overflow-hidden rounded-[24px] border border-line bg-surface shadow-[0_28px_70px_-52px_rgba(15,23,42,0.45)] lg:grid-cols-[296px_minmax(0,1fr)] 2xl:grid-cols-[312px_minmax(0,1fr)]">
        {/* ── Contact list ── */}
        <section className={`flex min-h-0 flex-col overflow-hidden border-r border-line bg-surface ${reading && active ? "max-lg:hidden" : ""}`}>
          <div className="border-b border-line px-4 py-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="font-display text-xl font-bold tracking-tight text-ink">Chat del equipo</h1>
                <p className="mt-1 text-xs text-ink-2">
                  {state.clinicLabel}
                </p>
              </div>
              <div className="flex items-center gap-2.5 text-[11px] text-ink-2">
                <span>
                  Contactos <span className="font-semibold text-ink">{state.contacts.length}</span>
                </span>
                <span className="h-1.5 w-1.5 rounded-full bg-success" />
                <span>
                  En línea <span className="font-semibold text-ink">{state.onlineCount}</span>
                </span>
              </div>
            </div>

            <label className="mt-3 flex items-center gap-2.5 rounded-[18px] border border-line bg-surface-2 px-3.5 py-2.5 text-ink-3 transition focus-within:border-line focus-within:bg-surface">
              <SearchIcon />
              <input
                value={state.search}
                onChange={(e) => actions.setSearch(e.target.value)}
                placeholder="Buscar por nombre, correo o cargo"
                aria-label="Buscar a alguien del equipo"
                className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-ink-3"
              />
            </label>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
            {state.loading && (
              <div className="space-y-2.5">
                {[1, 2, 3, 4].map((item) => (
                  <div key={item} className="animate-pulse rounded-[20px] border border-line bg-surface px-3 py-3">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-line" />
                      <div className="min-w-0 flex-1">
                        <div className="h-4 w-32 rounded bg-line" />
                        <div className="mt-2 h-3 w-24 rounded bg-surface-2" />
                        <div className="mt-2 h-3 w-40 rounded bg-surface-2" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mb-2 flex items-center justify-between px-2 pt-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Grupos</p>
              <button
                type="button"
                onClick={() => setGroupDialog({ open: true, group: null })}
                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-accent-strong hover:bg-accent-soft"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
                Nuevo grupo
              </button>
            </div>
            <div className="mb-3 space-y-1.5">
              {state.filteredGroups.map((g) => {
                const selected = g.id === group?.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => open(GROUP_PREFIX + g.id)}
                    className={`w-full rounded-[20px] border px-3 py-3 text-left transition ${
                      selected ? "border-line bg-surface-2 shadow-[0_20px_45px_-35px_rgba(15,23,42,0.4)]" : "border-transparent bg-transparent hover:border-line hover:bg-surface-2"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <GroupAvatar name={g.name} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-ink">{g.name}</p>
                            <p className="mt-0.5 truncate text-[13px] text-ink-2">{g.memberIds.length} personas</p>
                          </div>
                          {g.unread ? (
                            <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-on-accent" aria-label={`${g.unread} sin leer`}>
                              {g.unread > 99 ? "99+" : g.unread}
                            </span>
                          ) : (
                            <span className="shrink-0 text-[11px] text-ink-3">{formatContactActivity(g.lastMessageAt, false)}</span>
                          )}
                        </div>
                        <p className="mt-2 truncate text-[13px] text-ink-2">{g.lastMessageText ?? "Sin mensajes"}</p>
                      </div>
                    </div>
                  </button>
                );
              })}
              {!state.filteredGroups.length ? <p className="px-2 text-xs text-ink-3">{state.search ? "Ningún grupo coincide." : "Crea uno para hablar con varias personas a la vez."}</p> : null}
            </div>
            <p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Personas</p>

            {!state.loading && state.filteredContacts.length === 0 && (
              <div className="rounded-[28px] border border-dashed border-line bg-surface-2 px-4 py-10 text-center">
                <p className="text-sm font-medium text-ink">Sin contactos para mostrar</p>
                <p className="mt-2 text-sm text-ink-2">
                  Cuando haya más personas activas en esta sede, aparecerán aquí.
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              {state.filteredContacts.map((contact) => {
                const selected = contact.id === state.selectedContact?.id;
                return (
                  <button
                    key={contact.id}
                    type="button"
                    onClick={() => open(contact.id)}
                    className={`w-full rounded-[20px] border px-3 py-3 text-left transition ${
                      selected
                        ? "border-line bg-surface-2 shadow-[0_20px_45px_-35px_rgba(15,23,42,0.4)]"
                        : "border-transparent bg-transparent hover:border-line hover:bg-surface-2"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="relative">
                        <ContactAvatar contact={contact} selected={selected} />
                        <span
                          className={`absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-white ${
                            contact.isOnline ? "bg-success" : "bg-ink-3"
                          }`}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-ink">
                              {getDisplayName(contact)}
                            </p>
                            <p className="mt-0.5 truncate text-[13px] text-ink-2">
                              {getContactSubtitle(contact)}
                            </p>
                          </div>
                          <span className="shrink-0 text-[11px] text-ink-3">
                            {formatContactActivity(contact.lastMessageAt, contact.isOnline)}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <span
                            className={`inline-flex h-2 w-2 rounded-full ${
                              contact.isOnline ? "bg-success" : "bg-ink-3"
                            }`}
                          />
                          <p className="truncate text-[13px] text-ink-2">
                            {getContactLastMessagePreview(contact)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* ── Messages panel ── */}
        <section
          className={`relative flex min-h-0 min-w-0 flex-col overflow-hidden ${reading && active ? "" : "max-lg:hidden"} bg-[linear-gradient(180deg,rgba(255,255,255,0.98),rgba(246,248,252,0.96))]`}
          onDragEnter={active ? actions.handleDragEnter : undefined}
          onDragLeave={active ? actions.handleDragLeave : undefined}
          onDragOver={active ? actions.handleDragOver : undefined}
          onDrop={active ? actions.handleDrop : undefined}
        >
          {state.dragging && active && (
            <div className="absolute inset-0 z-50 flex items-center justify-center rounded-[32px] border-2 border-dashed border-accent bg-accent-soft backdrop-blur-sm">
              <div className="text-center">
                <PaperclipIcon className="mx-auto h-10 w-10 text-accent-strong" />
                <p className="mt-3 text-base font-semibold text-accent-strong">Suelta el archivo aquí</p>
                <p className="mt-1 text-sm text-accent-strong">Imágenes, PDFs, documentos (hasta 10 MB)</p>
              </div>
            </div>
          )}

          {active ? (
            <>
              <div className="border-b border-line px-4 py-3">
                <button type="button" onClick={() => setReading(false)} className="-ml-1 mb-2 inline-flex h-9 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-accent-strong lg:hidden">
                  <ArrowLeft className="h-4 w-4" aria-hidden /> Todas las conversaciones
                </button>
                {group ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <GroupAvatar name={group.name} className="h-12 w-12 rounded-full text-sm" />
                      <div className="min-w-0">
                        <h2 className="truncate text-lg font-semibold tracking-tight text-ink sm:text-xl">{group.name}</h2>
                        <p className="mt-1 line-clamp-1 text-[13px] text-ink-2">{group.memberNames.join(", ")}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {group.canManage ? (
                        <button type="button" onClick={() => setGroupDialog({ open: true, group })} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-2">
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                          Editar
                        </button>
                      ) : null}
                      <button type="button" onClick={() => void leave(group)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-2">
                        <LogOut className="h-3.5 w-3.5" aria-hidden />
                        Salir
                      </button>
                      {group.canManage ? (
                        <button type="button" onClick={() => void archive(group)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium text-danger hover:bg-danger-soft">
                          <Archive className="h-3.5 w-3.5" aria-hidden />
                          Archivar
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : state.selectedContact ? (
                <div className="flex items-center justify-between gap-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <ContactAvatar
                      contact={state.selectedContact}
                      className="h-12 w-12 rounded-full text-sm"
                    />
                    <div className="min-w-0">
                      <h2 className="truncate text-lg font-semibold tracking-tight text-ink sm:text-xl">
                        {getDisplayName(state.selectedContact)}
                      </h2>
                      <div className="mt-1 flex flex-wrap items-center gap-2.5 text-[13px] text-ink-2">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                            state.selectedContact.isOnline
                              ? "bg-success-soft text-success"
                              : "bg-line text-ink-2"
                          }`}
                        >
                          {state.selectedContact.isOnline ? "En línea" : "Desconectado"}
                        </span>
                        <span>{getContactSubtitle(state.selectedContact)}</span>
                      </div>
                    </div>
                  </div>
                </div>
                ) : null}
              </div>

              <div className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3.5">
                  <div className="space-y-3.5">
                    {state.messagesLoading && (
                      <div className="rounded-[28px] border border-line bg-surface px-4 py-5 text-sm text-ink-2">
                        Cargando mensajes...
                      </div>
                    )}

                    {!state.messagesLoading && state.messages.length === 0 && (
                      <div className="rounded-[28px] border border-dashed border-line bg-surface px-4 py-10 text-center text-sm text-ink-2">
                        {group ? "Aún no hay mensajes en este grupo." : "Aún no hay mensajes con esta persona."}
                      </div>
                    )}

                    {state.messages.map((message, index) => {
                      const own = message.senderId === state.currentUserId;
                      const previousMessage = state.messages[index - 1];
                      const showDayDivider =
                        !previousMessage ||
                        new Date(previousMessage.createdAt).toDateString() !==
                          new Date(message.createdAt).toDateString();

                      if (message.system) {
                        return (
                          <div key={message.id} className="space-y-3.5">
                            {showDayDivider && (
                              <div className="flex items-center gap-3 py-2">
                                <div className="h-px flex-1 bg-line" />
                                <span className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink-2">{formatMessageDayLabel(message.createdAt)}</span>
                                <div className="h-px flex-1 bg-line" />
                              </div>
                            )}
                            <p className="text-center text-xs text-ink-3">
                              {message.text} · {formatMessageTime(message.createdAt)}
                            </p>
                          </div>
                        );
                      }

                      return (
                        <div key={message.id} className="space-y-3.5">
                          {showDayDivider && (
                            <div className="flex items-center gap-3 py-2">
                              <div className="h-px flex-1 bg-line" />
                              <span className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink-2">
                                {formatMessageDayLabel(message.createdAt)}
                              </span>
                              <div className="h-px flex-1 bg-line" />
                            </div>
                          )}

                          <div className={`flex gap-3 ${own ? "justify-end" : "justify-start"}`}>
                            {!own && (
                              <div className="pt-1">
                                {group ? (
                                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[linear-gradient(135deg,#dbeafe,#eff6ff)] text-xs font-semibold text-accent-strong" aria-hidden>
                                    {initialsOf(message.senderName ?? "")}
                                  </div>
                                ) : (
                                  <ContactAvatar contact={state.selectedContact!} className="h-10 w-10 rounded-full text-xs" />
                                )}
                              </div>
                            )}

                            <div className={`flex max-w-[86%] flex-col ${own ? "items-end" : "items-start"}`}>
                              {group && !own ? <p className="mb-1 px-1 text-xs font-medium text-ink-2">{message.senderName}</p> : null}
                              <div
                                className={`rounded-[22px] border px-4 py-2.5 shadow-[0_20px_40px_-34px_rgba(15,23,42,0.35)] ${
                                  own
                                    ? "border-accent bg-accent text-on-accent"
                                    : "border-line bg-surface text-ink"
                                }`}
                              >
                                <div className="space-y-2">
                                  {message.attachmentUrl && isImageType(message.attachmentType) && (
                                    <button
                                      type="button"
                                      className="block"
                                      aria-label={`Ver ${message.attachmentName ?? "la imagen"} en grande`}
                                      onClick={() => files.open(message.attachmentUrl!, message.attachmentType || "image/jpeg", message.attachmentName ?? "Imagen")}
                                    >
                                      <img
                                        src={message.attachmentUrl}
                                        alt={message.attachmentName ?? "imagen"}
                                        className="max-h-64 rounded-2xl object-contain"
                                      />
                                    </button>
                                  )}

                                  {message.attachmentUrl && isAudioType(message.attachmentType) && <AudioMessage url={message.attachmentUrl} name={message.attachmentName} own={own} />}

                                  {message.attachmentUrl && !isImageType(message.attachmentType) && !isAudioType(message.attachmentType) && (
                                    <button
                                      type="button"
                                      onClick={() => files.open(message.attachmentUrl!, message.attachmentType, message.attachmentName ?? "Archivo")}
                                      className={`flex w-full items-center gap-3 text-left rounded-2xl px-3 py-2.5 text-sm transition ${
                                        own ? "bg-white/10 hover:bg-white/20" : "bg-surface-2 hover:bg-surface-2"
                                      }`}
                                    >
                                      <div
                                        className={`flex h-11 w-11 items-center justify-center rounded-2xl ${
                                          own ? "bg-white/10" : "bg-line"
                                        }`}
                                      >
                                        <FileIcon className="h-5 w-5 shrink-0" />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate font-medium">{message.attachmentName}</p>
                                        {message.attachmentSize != null && (
                                          <p className={`text-xs ${own ? "text-ink-3" : "text-ink-3"}`}>
                                            {formatFileSize(message.attachmentSize)}
                                          </p>
                                        )}
                                      </div>
                                    </button>
                                  )}

                                  {message.text && (
                                    <p className="whitespace-pre-wrap break-words text-sm leading-6">
                                      {group ? withMentions(message.text, group.memberNames, own) : message.text}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <p className="mt-2 px-1 text-[11px] text-ink-3">
                                {formatMessageTime(message.createdAt)}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={refs.messagesEndRef} />
                  </div>
                </div>

                <div className="border-t border-line bg-white/90 p-2.5">
                  {state.selectedFile && (
                    <div className="mb-2.5 flex items-center gap-3 rounded-2xl border border-line bg-surface-2 px-3.5 py-2.5">
                      {state.filePreviewUrl ? (
                        <img
                          src={state.filePreviewUrl}
                          alt="preview"
                          className="h-14 w-14 rounded-2xl object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-line">
                          <FileIcon className="h-6 w-6 text-ink-2" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink">
                          {state.selectedFile.name}
                        </p>
                        <p className="text-xs text-ink-3">
                          {formatFileSize(state.selectedFile.size)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={actions.clearSelectedFile}
                        aria-label="Quitar el archivo"
                        className="grid h-9 w-9 place-items-center rounded-full text-ink-3 transition hover:bg-line hover:text-ink-2"
                      >
                        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  )}
                  <div className="relative flex items-end gap-2">
                    <input
                      ref={refs.fileInputRef}
                      type="file"
                      accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
                      onChange={actions.handleFileSelect}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => refs.fileInputRef.current?.click()}
                      disabled={state.sending}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-line bg-surface text-ink-2 transition hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
                      title="Adjuntar archivo (clic, arrastrar o pegar imagen)"
                    >
                      <PaperclipIcon />
                    </button>
                    <MentionComposer
                      value={state.draft}
                      onChange={actions.setDraft}
                      onPaste={actions.handlePaste}
                      members={mentionable}
                      placeholder="Escribe un mensaje"
                      label={`Mensaje para ${group ? group.name : state.selectedContact?.firstName || "esta persona"}`}
                      className="block min-h-[56px] resize-none rounded-[20px] border border-line bg-surface-2 px-3.5 py-3 text-sm text-ink outline-none transition focus:border-line focus:bg-surface"
                    />
                    <AudioRecorder key={group?.id ?? state.selectedContact?.id} disabled={state.sending} onSend={actions.handleSendMessage} />
                    <button
                      type="button"
                      onClick={() => void actions.handleSendMessage()}
                      disabled={state.sending || (!state.draft.trim() && !state.selectedFile)}
                      className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-2xl bg-accent px-3.5 text-sm font-medium text-on-accent transition hover:bg-accent disabled:cursor-not-allowed disabled:bg-ink-3"
                    >
                      <SendIcon />
                      {state.sending ? "Enviando..." : "Enviar"}
                    </button>
                  </div>
                  <p className="mt-2 px-1 text-xs text-ink-3 [@media(pointer:coarse)]:hidden">
                    {group ? "Con @ le avisas a alguien del grupo. " : ""}Puedes arrastrar un archivo o pegar una imagen con Ctrl+V.
                  </p>
                </div>
              </div>
            </>
          ) : (
            <div className="flex h-full min-h-[72vh] items-center justify-center px-6 text-center">
              <div className="max-w-md rounded-[32px] border border-dashed border-line bg-white/90 px-8 py-10 shadow-sm">
                <p className="text-lg font-semibold text-ink">Selecciona un contacto</p>
                <p className="mt-2 text-sm text-ink-2">
                  La conversación aparecerá aquí cuando elijas a alguien de la sede.
                </p>
              </div>
            </div>
          )}
        </section>
      </div>
      <GroupDialog
        open={groupDialog.open}
        group={groupDialog.group}
        contacts={state.contacts}
        onClose={() => setGroupDialog({ open: false, group: null })}
        onSave={actions.saveGroup}
      />
      {files.viewer}
    </div>
  );
}
