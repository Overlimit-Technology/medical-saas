"use client";

import { attachmentLine } from "@/lib/chat/audio";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChatRepositoryHttp } from "@/data/chat/ChatRepository";
import type { ChatGroup, ChatMessage, Contact, ContactRole } from "@/domain/chat/entities/Chat";
import {
  GetChatContactsUseCase,
  GetChatMessagesUseCase,
  SendChatMessageUseCase,
  UploadChatAttachmentUseCase,
} from "@/domain/chat/usecases/ChatUseCases";

export type { ChatGroup, ChatMessage, Contact, ContactRole };

/** Los grupos se seleccionan con el prefijo «g:» para no chocar con los id de contactos. */
export const GROUP_PREFIX = "g:";

export function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

async function jsonOrThrow<T>(res: Response | null, fallback: string): Promise<T> {
  const j = await res?.json().catch(() => null);
  if (!res?.ok || !j?.ok) throw new Error(j?.error ?? fallback);
  return j as T;
}

export const ROLE_LABELS: Record<ContactRole, string> = {
  ADMIN: "Administrador",
  DOCTOR: "Doctor",
  SECRETARY: "Secretaria",
};

export function getDisplayName(contact: Contact) {
  const fullName = `${contact.firstName} ${contact.lastName}`.trim();
  return fullName || contact.email;
}

export function getContactSubtitle(contact: Contact) {
  const roleLabel = ROLE_LABELS[contact.role];
  return contact.specialty ? `${roleLabel} · ${contact.specialty}` : roleLabel;
}

export function getInitials(contact: Contact) {
  const seed = `${contact.firstName} ${contact.lastName}`.trim() || contact.email;
  return seed
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isImageType(mimeType?: string) {
  return mimeType?.startsWith("image/") ?? false;
}

export function formatMessageTime(value: string) {
  const date = new Date(value);
  return new Intl.DateTimeFormat("es-CL", {
    hour: "2-digit",
    minute: "2-digit", hourCycle: "h23",
  }).format(date);
}

export function formatMessageDayLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  const sameDay = (left: Date, right: Date) =>
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate();

  if (sameDay(date, today)) return "Hoy";
  if (sameDay(date, yesterday)) return "Ayer";

  return new Intl.DateTimeFormat("es-CL", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

function getContactSortTimestamp(contact: Contact) {
  if (!contact.lastMessageAt) return 0;
  const parsed = new Date(contact.lastMessageAt);
  return Number.isNaN(parsed.getTime()) ? 0 : parsed.getTime();
}

function sortContactsByRecency(items: Contact[]) {
  return [...items].sort((left, right) => {
    const rightTime = getContactSortTimestamp(right);
    const leftTime = getContactSortTimestamp(left);

    if (rightTime !== leftTime) {
      return rightTime - leftTime;
    }

    if (left.isOnline !== right.isOnline) {
      return left.isOnline ? -1 : 1;
    }

    const leftName = getDisplayName(left);
    const rightName = getDisplayName(right);
    return leftName.localeCompare(rightName, "es", { sensitivity: "base" });
  });
}

export function getContactLastMessagePreview(contact: Contact) {
  const text = contact.lastMessageText?.trim();
  if (text) return text;
  return contact.email;
}

export function formatContactActivity(lastMessageAt: string | null, isOnline: boolean) {
  if (isOnline) return "Activo";
  if (!lastMessageAt) return "Sin mensajes";

  const date = new Date(lastMessageAt);
  if (Number.isNaN(date.getTime())) return "Sin actividad";

  const now = new Date();
  const sameDay =
    now.getFullYear() === date.getFullYear() &&
    now.getMonth() === date.getMonth() &&
    now.getDate() === date.getDate();

  if (sameDay) {
    return new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
  }

  return new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "2-digit" }).format(date);
}

export function useChatViewModel() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [clinicLabel, setClinicLabel] = useState("Sede actual");
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragCounterRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  /** Conversación que se pidió por última vez: una respuesta lenta de otra no pisa la actual. */
  const currentRequestRef = useRef<string | null>(null);

  const { getChatContactsUseCase, getChatMessagesUseCase, uploadChatAttachmentUseCase, sendChatMessageUseCase } =
    useMemo(() => {
      const repo = new ChatRepositoryHttp();
      return {
        getChatContactsUseCase: new GetChatContactsUseCase(repo),
        getChatMessagesUseCase: new GetChatMessagesUseCase(repo),
        uploadChatAttachmentUseCase: new UploadChatAttachmentUseCase(repo),
        sendChatMessageUseCase: new SendChatMessageUseCase(repo),
      };
    }, []);

  const loadContacts = useCallback(
    async (showLoader = false) => {
      if (showLoader) setLoading(true);
      try {
        const result = await getChatContactsUseCase.execute();
        setContacts(sortContactsByRecency(result.contacts));
        setClinicLabel(result.clinicLabel);
        setSelectedId((current) => {
          if (current?.startsWith(GROUP_PREFIX)) return current;
          if (current && result.contacts.some((contact) => contact.id === current)) {
            return current;
          }
          return result.contacts[0]?.id ?? null;
        });
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "No se pudieron cargar los contactos.");
        setContacts([]);
        setSelectedId(null);
      } finally {
        if (showLoader) setLoading(false);
      }
    },
    [getChatContactsUseCase]
  );

  const loadGroups = useCallback(async () => {
    const res = await fetch("/api/chat/groups", { cache: "no-store" }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (res?.ok && j?.ok) setGroups(j.items);
  }, []);

  const loadMessages = useCallback(
    async (contactId: string, showLoader = false) => {
      currentRequestRef.current = contactId;
      if (!contactId) {
        setMessages([]);
        return;
      }
      if (showLoader) setMessagesLoading(true);
      const stale = () => currentRequestRef.current !== contactId;
      try {
        const result = contactId.startsWith(GROUP_PREFIX)
          ? await fetch(`/api/chat/groups/${contactId.slice(GROUP_PREFIX.length)}/messages`, { cache: "no-store" })
              .catch(() => null)
              .then((res) => jsonOrThrow<{ currentUserId: string; items: ChatMessage[] }>(res, "No se pudieron cargar los mensajes."))
              .then((j) => ({ currentUserId: j.currentUserId, messages: j.items }))
          : await getChatMessagesUseCase.execute(contactId);
        if (stale()) return;
        setCurrentUserId(result.currentUserId);
        setMessages(
          [...result.messages].sort(
            (left, right) =>
              new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
          )
        );
      } catch (loadError) {
        if (stale()) return;
        setError(loadError instanceof Error ? loadError.message : "No se pudieron cargar los mensajes.");
        setMessages([]);
      } finally {
        if (showLoader && !stale()) setMessagesLoading(false);
      }
    },
    [getChatMessagesUseCase]
  );

  useEffect(() => {
    setError(null);
    void loadContacts(true);
    void loadGroups();
  }, [loadContacts, loadGroups]);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    setError(null);
    void loadMessages(selectedId, true);
  }, [loadMessages, selectedId]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadContacts(false);
      void loadGroups();
      if (selectedId) void loadMessages(selectedId, false);
    }, 3000);
    return () => window.clearInterval(intervalId);
  }, [loadContacts, loadGroups, loadMessages, selectedId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages, messagesLoading, selectedId]);

  const filteredContacts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return contacts;
    return contacts.filter((contact) => {
      const haystack = [
        getDisplayName(contact),
        contact.email,
        ROLE_LABELS[contact.role],
        contact.specialty ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [contacts, search]);

  const filteredGroups = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return groups;
    return groups.filter((g) => [g.name, ...g.memberNames].join(" ").toLowerCase().includes(query));
  }, [groups, search]);

  const selectedGroup = selectedId?.startsWith(GROUP_PREFIX) ? groups.find((g) => GROUP_PREFIX + g.id === selectedId) ?? null : null;

  const selectedContact = selectedId?.startsWith(GROUP_PREFIX)
    ? null
    : filteredContacts.find((contact) => contact.id === selectedId) ??
      contacts.find((contact) => contact.id === selectedId) ??
      null;

  /** F-032 · Crear, cambiar o salir de un grupo. Devuelve un error legible o null. */
  const saveGroup = useCallback(
    async (input: { id?: string; name: string; memberIds: string[] }) => {
      try {
        const res = await fetch(input.id ? `/api/chat/groups/${input.id}` : "/api/chat/groups", {
          method: input.id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: input.name, memberIds: input.memberIds }),
        }).catch(() => null);
        const j = await jsonOrThrow<{ id?: string }>(res, "No se pudo guardar el grupo.");
        await loadGroups();
        setSelectedId(GROUP_PREFIX + (input.id ?? j.id));
        return null;
      } catch (e) {
        return e instanceof Error ? e.message : "No se pudo guardar el grupo.";
      }
    },
    [loadGroups]
  );

  const leaveGroup = useCallback(
    async (id: string, archive = false) => {
      try {
        const res = await fetch(archive ? `/api/chat/groups/${id}` : `/api/chat/groups/${id}/salir`, {
          method: archive ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: archive ? JSON.stringify({ archive: true }) : undefined,
        }).catch(() => null);
        await jsonOrThrow(res, "No se pudo completar.");
        setSelectedId(contacts[0]?.id ?? null);
        await loadGroups();
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo completar.");
      }
    },
    [contacts, loadGroups]
  );

  const processFile = useCallback((file: File) => {
    setError(null);
    if (file.size > 10 * 1024 * 1024) {
      setError("El archivo excede el limite de 10MB.");
      return;
    }
    setSelectedFile(file);
    if (file.type.startsWith("image/")) {
      setFilePreviewUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous);
        return URL.createObjectURL(file);
      });
      return;
    }
    setFilePreviewUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return null;
    });
  }, []);

  const handleFileSelect = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (file) processFile(file);
    },
    [processFile]
  );

  const clearSelectedFile = useCallback(() => {
    setSelectedFile(null);
    setFilePreviewUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return null;
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  const handleDragEnter = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current += 1;
    if (event.dataTransfer.types.includes("Files")) setDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current -= 1;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setDragging(false);
    }
  }, []);

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      dragCounterRef.current = 0;
      setDragging(false);
      const file = event.dataTransfer.files?.[0];
      if (file) processFile(file);
    },
    [processFile]
  );

  const handlePaste = useCallback(
    (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const clipboardItems = event.clipboardData?.items;
      if (!clipboardItems) return;

      const imageItem = Array.from(clipboardItems).find(
        (item) => item.kind === "file" && item.type.startsWith("image/")
      );
      if (!imageItem) return;

      const pastedImage = imageItem.getAsFile();
      if (!pastedImage) return;

      event.preventDefault();
      processFile(pastedImage);
    },
    [processFile]
  );

  const onlineCount = contacts.filter((contact) => contact.isOnline).length;

  const handleSendMessage = async (audio?: File) => {
    if (!selectedContact && !selectedGroup) return;
    // Un audio sale solo: lo escrito y el archivo elegido quedan esperando.
    const text = audio ? "" : draft.trim();
    const file = audio ?? selectedFile;
    if (!text && !file) return;

    setSending(true);
    setError(null);
    try {
      const attachment = file
        ? await uploadChatAttachmentUseCase.execute(file)
        : undefined;

      if (selectedGroup) {
        const res = await fetch(`/api/chat/groups/${selectedGroup.id}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, attachment }),
        }).catch(() => null);
        const j = await jsonOrThrow<{ item: ChatMessage }>(res, "No se pudo enviar el mensaje.");
        setMessages((current) => [...current, j.item]);
        if (!audio) {
          setDraft("");
          clearSelectedFile();
        }
        void loadGroups();
        return true;
      }
      if (!selectedContact) return;
      const message = await sendChatMessageUseCase.execute({
        recipientId: selectedContact.id,
        text,
        attachment,
      });

      setMessages((current) =>
        [...current, message].sort(
          (left, right) =>
            new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
        )
      );

      const messagePreview =
        message.text.trim() || attachmentLine(message.attachmentType, message.attachmentName);
      setContacts((current) =>
        sortContactsByRecency(
          current.map((contact) =>
            contact.id === selectedContact.id
              ? {
                  ...contact,
                  lastMessageAt: message.createdAt,
                  lastMessageText: messagePreview,
                }
              : contact
          )
        )
      );

      if (!audio) {
        setDraft("");
        clearSelectedFile();
      }
      return true;
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "No se pudo enviar el mensaje.");
    } finally {
      setSending(false);
    }
  };

  return {
    state: {
      contacts,
      filteredContacts,
      selectedContact,
      groups,
      filteredGroups,
      selectedGroup,
      search,
      clinicLabel,
      loading,
      messagesLoading,
      sending,
      error,
      messages,
      currentUserId,
      draft,
      selectedFile,
      filePreviewUrl,
      dragging,
      onlineCount,
    },
    actions: {
      setSelectedId,
      setSearch,
      saveGroup,
      leaveGroup,
      setDraft,
      handleSendMessage,
      handleFileSelect,
      clearSelectedFile,
      handleDragEnter,
      handleDragLeave,
      handleDragOver,
      handleDrop,
      handlePaste,
    },
    refs: {
      fileInputRef,
      messagesEndRef,
    },
  };
}
