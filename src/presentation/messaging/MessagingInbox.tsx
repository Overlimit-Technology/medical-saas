"use client";

import "./messaging.css";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useConfirm, usePrompt, useToast } from "@/presentation/common/dialogs";
import { MessagingRepositoryHttp, newClientMessageId } from "@/data/messaging/MessagingRepository";
import { ProfileRepositoryHttp } from "@/data/profile/ProfileRepository";
import { GetMyProfileUseCase } from "@/domain/profile/usecases/ProfileUseCases";
import type {
  ContactCard,
  InboxConversation,
  InboxMessage,
  InboxSnapshot,
  InboxStatus,
  WhatsAppTemplate,
} from "@/domain/messaging/entities";
import { isReplyOverdue } from "@/domain/messaging/inboxRules";
import { firstMessageTitle } from "@/lib/chat/firstMessages";
import ConversationList, { EMPTY_FILTERS, filterConversations, isSnoozed, type ListFilters } from "./ConversationList";
import ChatPane from "./ChatPane";
import ContactPanel from "./ContactPanel";
import AssistantPanel from "./AssistantPanel";
import { useCrmTheme } from "./useCrmTheme";
import { useFileViewer } from "@/presentation/common/useFileViewer";

// Bandeja unificada (WhatsApp, Instagram, Messenger): lista | chat | ficha, con "Preguntar a la IA".
// En celular (o con menos de 700 px de ancho) se apila: lista -> chat -> ficha. Diseno: "CRM Mensajeria Zensya" (aprobado).

type MobileView = "list" | "chat" | "ficha";

const LIST_POLL_MS = 5_000;
const CHAT_POLL_MS = 3_000;

function errorText(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export default function MessagingInbox({ replyTargetMinutes, headerTools }: { replyTargetMinutes: number; headerTools?: ReactNode }) {
  const repo = useMemo(() => new MessagingRepositoryHttp(), []);
  const toast = useToast();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const files = useFileViewer("Archivo del chat");
  const { theme, cycle } = useCrmTheme();

  const [snapshot, setSnapshot] = useState<InboxSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // 2.4: si se llegó al cupo de WhatsApp sin cobro extra, se avisa antes de escribir.
  const [quotaBlocked, setQuotaBlocked] = useState(false);
  useEffect(() => {
    const check = () =>
      fetch("/api/messaging/whatsapp-usage", { cache: "no-store" })
        .then((r) => r.json())
        .then((j: { ok?: boolean; allowed?: boolean }) => setQuotaBlocked(Boolean(j.ok && j.allowed === false)))
        .catch(() => undefined);
    void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  const [filters, setFilters] = useState<ListFilters>(EMPTY_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [messagesFor, setMessagesFor] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<MobileView>("list");
  const [fichaOpen, setFichaOpen] = useState(true);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [card, setCard] = useState<ContactCard | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<WhatsAppTemplate[] | null>(null);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const [clinicLabel, setClinicLabel] = useState("la clínica");
  const [now, setNow] = useState(() => Date.now());
  const openedFromLink = useRef(false);
  const selectedRef = useRef<string | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  selectedRef.current = selectedId;

  const loadSnapshot = useCallback(async () => {
    try {
      const data = await repo.snapshot();
      setSnapshot(data);
      setLoadError(null);
      return data;
    } catch (error) {
      setLoadError(errorText(error, "No se pudieron cargar las conversaciones."));
      return null;
    }
  }, [repo]);

  const loadMessages = useCallback(
    async (id: string) => {
      try {
        const data = await repo.messages(id);
        if (selectedRef.current !== id) return;
        setMessages(data.items);
        setMessagesFor(id);
        setSnapshot((current) => (current ? { ...current, items: current.items.map((item) => (item.id === id ? data.conversation : item)) } : current));
      } catch (error) {
        if (selectedRef.current === id) toast({ message: errorText(error, "No se pudieron cargar los mensajes."), tone: "error" });
      }
    },
    [repo, toast]
  );

  const loadCard = useCallback(
    async (id: string) => {
      try {
        const data = await repo.contact(id);
        if (selectedRef.current === id) {
          setCard(data);
          setCardError(null);
        }
      } catch (error) {
        if (selectedRef.current === id) setCardError(errorText(error, "No se pudo cargar la ficha."));
      }
    },
    [repo]
  );

  // Carga inicial: conversaciones y nombre de la sede.
  useEffect(() => {
    void loadSnapshot();
    new GetMyProfileUseCase(new ProfileRepositoryHttp())
      .execute()
      .then((profile) => profile.clinicLabel && setClinicLabel(profile.clinicLabel))
      .catch(() => undefined);
  }, [loadSnapshot]);

  // Selecciona la primera conversacion en escritorio (en celular se parte en la lista).
  useEffect(() => {
    if (!snapshot || selectedId || snapshot.items.length === 0) return;
    if (!openedFromLink.current) {
      openedFromLink.current = true;
      const params = new URLSearchParams(window.location.search);
      const id = params.get("conversacion");
      if (params.get("filtro") === "fuera-de-plazo") {
        setFilters((current) => ({ ...current, overdueOnly: true }));
        setMobileView("list");
        return;
      }
      if (id && snapshot.items.some((item) => item.id === id)) {
        setSelectedId(id);
        setMobileView("chat");
        setFichaOpen(false);
        return;
      }
    }
    if (new URLSearchParams(window.location.search).get("filtro") === "fuera-de-plazo") return;
    // Mismo corte que el CSS (@container 699px): con espacio para lista y chat se abre la primera.
    const width = shellRef.current?.clientWidth ?? 0;
    if (width >= 700) setSelectedId(snapshot.items[0].id);
    // Con menos de 1200 px la ficha se superpone al chat: parte cerrada.
    if (width < 1200) setFichaOpen(false);
  }, [snapshot, selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    setMessages([]);
    setMessagesFor(null);
    setCard(null);
    setCardError(null);
    void loadMessages(selectedId);
    void loadCard(selectedId);
  }, [selectedId, loadMessages, loadCard]);

  // Actualizacion periodica (solo con la pestana visible). 2.1 (d): SSE no es simple en funciones sin estado
  // (Vercel) y Mongo sin change streams, asi que se mantiene la consulta; al volver a la pestana se pone al dia de inmediato.
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    const list = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadSnapshot();
    }, LIST_POLL_MS);
    const chat = window.setInterval(() => {
      const id = selectedRef.current;
      if (id && document.visibilityState === "visible") void loadMessages(id);
    }, CHAT_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void loadSnapshot();
      if (selectedRef.current) void loadMessages(selectedRef.current);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(list);
      window.clearInterval(chat);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadSnapshot, loadMessages]);

  const demo = snapshot?.mode.demo ?? false;
  const displayClinic = demo ? "Clínica Demo" : clinicLabel;
  const items = useMemo(() => snapshot?.items ?? [], [snapshot]);
  const overdue = useMemo(
    () => new Set(items.filter((item) => isReplyOverdue(item, replyTargetMinutes, now)).map((item) => item.id)),
    [items, replyTargetMinutes, now]
  );
  // Búsqueda dentro de los mensajes (D-183), con una pausa para no consultar en cada tecla.
  const [hits, setHits] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const q = filters.q.trim();
    if (q.length < 3) {
      setHits(new Map());
      return;
    }
    const t = window.setTimeout(() => {
      fetch(`/api/chat-meta/messages/search?q=${encodeURIComponent(q)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((j: { ok?: boolean; items?: Array<{ conversationId: string; snippet: string }> }) => setHits(new Map((j.items ?? []).map((h) => [h.conversationId, h.snippet]))))
        .catch(() => setHits(new Map()));
    }, 350);
    return () => window.clearTimeout(t);
  }, [filters.q]);
  const folderCounts = useMemo(
    () => ({
      inbox: items.filter((i) => (i.folder ?? "inbox") === "inbox").length,
      starred: items.filter((i) => i.starred && i.folder !== "spam").length,
      archive: items.filter((i) => i.folder === "archive").length,
      spam: items.filter((i) => i.folder === "spam").length,
      snoozed: items.filter((i) => isSnoozed(i)).length,
    }),
    [items],
  );
  const visible = useMemo(() => {
    const filtered = filterConversations(items, filters, snapshot?.currentUserId ?? "", hits);
    return filters.overdueOnly ? filtered.filter((item) => overdue.has(item.id)) : filtered;
  }, [items, filters, snapshot?.currentUserId, overdue, hits]);
  const selected: InboxConversation | null = items.find((item) => item.id === selectedId) ?? null;

  const select = (id: string) => {
    setSelectedId(id);
    setMobileView("chat");
    setAssistantOpen(false);
    setSnapshot((current) => (current ? { ...current, items: current.items.map((item) => (item.id === id ? { ...item, unreadCount: 0 } : item)) } : current));
  };

  const replaceConversation = (conversation: InboxConversation) =>
    setSnapshot((current) => (current ? { ...current, items: current.items.map((item) => (item.id === conversation.id ? conversation : item)) } : current));

  const refreshAll = async (id: string) => {
    await Promise.all([loadMessages(id), loadSnapshot()]);
  };

  const onStatus = async (status: InboxStatus) => {
    if (!selected) return;
    try {
      replaceConversation(await repo.update(selected.id, { status }));
      toast({ message: `Conversación marcada como ${status === "OPEN" ? "Abierta" : status === "PENDING" ? "Pendiente" : "Resuelta"}`, tone: "success" });
      await refreshAll(selected.id);
    } catch (error) {
      toast({ message: errorText(error, "No se pudo cambiar el estado."), tone: "error" });
    }
  };

  const onAssign = async (userId: string | null) => {
    if (!selected) return;
    try {
      replaceConversation(await repo.update(selected.id, { assignedToUserId: userId }));
      const member = snapshot?.team.find((item) => item.id === userId);
      toast({ message: member ? `Asignada a ${member.name}` : "Conversación sin asignar", tone: "success" });
      await refreshAll(selected.id);
    } catch (error) {
      toast({ message: errorText(error, "No se pudo asignar."), tone: "error" });
    }
  };

  // Destacar, archivar o marcar como spam (D-183).
  const onFlag = async (patch: { starred?: boolean; folder?: "inbox" | "archive" | "spam"; snoozedUntil?: string | null }) => {
    if (!selected) return;
    try {
      replaceConversation(await repo.update(selected.id, patch));
      if (patch.snoozedUntil !== undefined) {
        toast({ tone: "success", message: patch.snoozedUntil ? "Conversación pospuesta." : "Posposición quitada." });
        await refreshAll(selected.id);
        return;
      }
      toast({ tone: "success", message: patch.starred !== undefined ? (patch.starred ? "Conversación destacada." : "Ya no está destacada.") : patch.folder === "archive" ? "Conversación archivada." : patch.folder === "spam" ? "Marcada como no deseada." : "Volvió a la bandeja." });
      if (patch.folder) await refreshAll(selected.id);
    } catch (error) {
      toast({ message: errorText(error, "No se pudo actualizar la conversación."), tone: "error" });
    }
  };

  const onTags = async (tags: string[]) => {
    if (!selected) return;
    try {
      replaceConversation(await repo.update(selected.id, { tags }));
    } catch (error) {
      toast({ message: errorText(error, "No se pudieron guardar las etiquetas."), tone: "error" });
    }
  };

  const afterSend = async (id: string, item: InboxMessage) => {
    setMessages((current) => (current.some((message) => message.id === item.id) ? current : [...current, item]));
    await refreshAll(id);
  };

  const onAddNote = async (text: string) => {
    if (!selected) return false;
    try {
      const res = await fetch(`/api/chat-meta/conversations/${encodeURIComponent(selected.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) throw new Error("No se pudo guardar la nota.");
      await loadMessages(selected.id);
      return true;
    } catch (error) {
      toast({ message: errorText(error, "No se pudo guardar la nota."), tone: "error" });
      return false;
    }
  };

  const onSendText = async (text: string) => {
    if (!selected) return false;
    try {
      await afterSend(selected.id, await repo.sendText(selected.id, text, newClientMessageId()));
      return true;
    } catch (error) {
      toast({ message: errorText(error, "No se pudo enviar el mensaje."), tone: "error" });
      await refreshAll(selected.id);
      return false;
    }
  };

  // 2.1 (b): copia un adjunto recibido a los documentos privados del paciente vinculado.
  const onSaveToRecord = async (message: InboxMessage, index: number) => {
    try {
      const res = await fetch("/api/chat-meta/media/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: message.id, index }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; code?: string; error?: string; item?: { title: string } } | null;
      if (res.ok && data?.ok) {
        toast({ message: `Guardado en la ficha: ${data.item?.title ?? "archivo"}.`, tone: "success" });
        return;
      }
      if (data?.code === "NOT_LINKED") setFichaOpen(true);
      toast({ message: data?.error ?? "No se pudo guardar el archivo en la ficha.", tone: "error" });
    } catch {
      toast({ message: "No se pudo guardar el archivo en la ficha.", tone: "error" });
    }
  };

  const onSendMedia = async (file: File, caption: string) => {
    if (!selected) return false;
    try {
      await afterSend(selected.id, await repo.sendMedia(selected.id, file, caption, newClientMessageId()));
      toast({ message: demo ? "Archivo enviado (simulado en el prototipo)." : "Archivo enviado.", tone: "success" });
      return true;
    } catch (error) {
      toast({ message: errorText(error, "No se pudo enviar el archivo."), tone: "error" });
      await refreshAll(selected.id);
      return false;
    }
  };

  const onLoadTemplates = useCallback(async () => {
    try {
      setTemplatesError(null);
      setTemplates(await repo.templates());
    } catch (error) {
      setTemplates([]);
      setTemplatesError(errorText(error, "No pudimos cargar tus textos."));
    }
  }, [repo]);

  const onSendTemplate = async (template: WhatsAppTemplate, params: string[]) => {
    if (!selected) return false;
    try {
      const item = await repo.sendTemplate({ conversationId: selected.id, templateName: template.name, language: template.language, params, clientMessageId: newClientMessageId() });
      await afterSend(selected.id, item);
      toast({ message: `«${firstMessageTitle(template.name)}» enviado.`, tone: "success" });
      return true;
    } catch (error) {
      toast({ message: errorText(error, "No se pudo enviar el texto."), tone: "error" });
      return false;
    }
  };

  const onSimulateInbound = async () => {
    if (!selected) return;
    const text = await prompt({
      title: "Simular mensaje del contacto",
      message: "Solo prototipo: el mensaje entra como si lo hubiera escrito el contacto (reabre la ventana de 24 h y suma no leídos).",
      label: "Mensaje",
      defaultValue: "Hola, ¿me pueden confirmar la hora?",
      multiline: true,
      validate: (value) => (value.trim() ? null : "Escribe el mensaje."),
    });
    if (!text?.trim()) return;
    try {
      await repo.simulateInbound(selected.id, text.trim());
      await refreshAll(selected.id);
    } catch (error) {
      toast({ message: errorText(error, "No se pudo simular el mensaje."), tone: "error" });
    }
  };

  const onDemoMenu = async () => {
    const reset = await confirm({
      title: "Modo prototipo",
      message:
        "Todos los datos de esta bandeja son ficticios (Clínica Demo) y los envíos a Meta están simulados. ¿Quieres reiniciar los datos de ejemplo? Se borran los cambios que hiciste en el prototipo.",
      confirmLabel: "Reiniciar datos de ejemplo",
      cancelLabel: "Cerrar",
    });
    if (!reset) return;
    try {
      await repo.resetDemo();
      setSelectedId(null);
      setTemplates(null);
      setMobileView("list");
      await loadSnapshot();
      toast({ message: "Datos de ejemplo reiniciados.", tone: "success" });
    } catch (error) {
      toast({ message: errorText(error, "No se pudieron reiniciar los datos."), tone: "error" });
    }
  };

  const onLink = async (patientId: string | null) => {
    if (!selected) return;
    try {
      await repo.linkPatient(selected.id, patientId);
      toast({ message: patientId ? "Contacto vinculado al paciente." : "Paciente desvinculado.", tone: "success" });
      await Promise.all([loadCard(selected.id), refreshAll(selected.id)]);
    } catch (error) {
      toast({ message: errorText(error, "No se pudo vincular."), tone: "error" });
    }
  };

  const onSearchPatients = useCallback(
    async (q: string) => {
      try {
        return await repo.searchPatients(q);
      } catch (error) {
        toast({ message: errorText(error, "No se pudo buscar."), tone: "error" });
        return [];
      }
    },
    [repo, toast]
  );

  const onLoadBooking = async () => {
    try {
      return await repo.bookingOptions();
    } catch (error) {
      toast({ message: errorText(error, "No se pudieron cargar los profesionales."), tone: "error" });
      return null;
    }
  };

  const onBook = async (input: { professionalId: string; boxId: string | null; date: string; time: string; durationMin: number }) => {
    if (!selected) return false;
    try {
      const label = await repo.book(selected.id, input);
      toast({ message: `Cita agendada para el ${label}`, tone: "success" });
      await Promise.all([loadCard(selected.id), refreshAll(selected.id)]);
      return true;
    } catch (error) {
      toast({ message: errorText(error, "No se pudo agendar."), tone: "error" });
      return false;
    }
  };

  const onAsk = useCallback(async (question: string) => repo.ask(question), [repo]);
  const closeAssistant = useCallback(() => setAssistantOpen(false), []);

  if (loadError && !snapshot) {
    const forbidden = loadError.includes("denegado");
    return (
      <div className="zcrm zcrm-page" data-theme={theme}>
        <div className="shell">
          <div className="empty" style={{ margin: "auto" }} role="alert">
            <p>{forbidden ? "No tienes permiso para ver la bandeja de mensajes. Pide a un administrador el permiso “Chat Meta”." : loadError}</p>
            {!forbidden && (
              <button type="button" className="btn" onClick={() => void loadSnapshot()}>
                Reintentar
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="zcrm zcrm-page" data-theme={theme}>
      <div className="shell" ref={shellRef}>
        <div className={`inbox${fichaOpen ? "" : " no-ficha"}`} data-m={mobileView}>
          <ConversationList
            items={items}
            visible={visible}
            tabs={snapshot?.tabs ?? { mine: 0, unassigned: 0, all: 0 }}
            filters={filters}
            onFilters={setFilters}
            selectedId={selectedId}
            onSelect={select}
            clinicLabel={displayClinic}
            demo={demo}
            onDemoMenu={() => void onDemoMenu()}
            onAssistant={() => setAssistantOpen(true)}
            theme={theme}
            onTheme={cycle}
            loading={!snapshot}
            now={now}
            overdueCount={overdue.size}
            hits={hits}
            folderCounts={folderCounts}
            extraTools={headerTools}
          />
          {selected ? (
            <ChatPane
              notice={
                quotaBlocked && selected.channel === "WHATSAPP" && !demo ? (
                  <div className="alert warn" role="alert" style={{ margin: "8px 12px 0" }}>
                    <span>
                      <b>Cupo de WhatsApp del mes completo.</b> No se pueden enviar mensajes por WhatsApp hasta el próximo mes o hasta que Administración active el cobro por mensaje extra en Configuración › Plan.
                    </span>
                  </div>
                ) : null
              }
              conversation={selected}
              messages={messagesFor === selected.id ? messages : []}
              loading={messagesFor !== selected.id}
              team={snapshot?.team ?? []}
              currentUserId={snapshot?.currentUserId ?? ""}
              clinicLabel={displayClinic}
              now={now}
              replyTargetMinutes={replyTargetMinutes}
              demo={demo}
              fichaOpen={fichaOpen}
              templates={templates}
              templatesError={templatesError}
              onLoadTemplates={onLoadTemplates}
              onBack={() => setMobileView("list")}
              onToggleFicha={() => setFichaOpen((open) => !open)}
              onOpenFichaMobile={() => {
                setFichaOpen(true);
                setMobileView("ficha");
              }}
              onStatus={onStatus}
              onAssign={onAssign}
              onAddNote={onAddNote}
              onSendText={onSendText}
              onFlag={(patch) => void onFlag(patch)}
              onSendMedia={onSendMedia}
              onSendTemplate={onSendTemplate}
              onSimulateInbound={() => void onSimulateInbound()}
              onOpenFile={(url, mime, name) => files.open(url, mime, name)}
              onSaveToRecord={(message, index) => void onSaveToRecord(message, index)}
              onError={(message) => toast({ message, tone: "error" })}
            />
          ) : (
            <section className="pane p-chat" aria-label="Conversación">
              <div className="chat-empty">
                <p>{items.length ? "Elige una conversación de la lista." : "Aquí verás los mensajes de la conversación que elijas."}</p>
              </div>
            </section>
          )}
          {selected && (
            <ContactPanel
              conversation={selected}
              card={card}
              cardError={cardError}
              team={snapshot?.team ?? []}
              clinicLabel={displayClinic}
              onClose={() => setFichaOpen(false)}
              onBackMobile={() => setMobileView("chat")}
              onStatus={onStatus}
              onAssign={onAssign}
              onTags={onTags}
              onSearchPatients={onSearchPatients}
              onLink={onLink}
              onLoadBooking={onLoadBooking}
              onBook={onBook}
              onInfo={(message) => toast({ message, tone: "info" })}
            />
          )}
        </div>
        {assistantOpen && (
          <AssistantPanel
            demo={demo}
            onAsk={onAsk}
            onClose={closeAssistant}
            onOpenConversation={(id) => {
              select(id);
            }}
          />
        )}
      </div>
      {files.viewer}
    </div>
  );
}
