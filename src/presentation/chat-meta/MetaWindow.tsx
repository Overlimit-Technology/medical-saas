"use client";

import { useEffect, useMemo, useRef, useState } from "react";

// Piezas compartidas por las dos bandejas de Meta (Chat Meta y CRM): indicador de la ventana de 24 h y
// selector de plantillas de WhatsApp con vista previa para escribir fuera de la ventana.

export function formatWindow(msLeft: number) {
  const totalMinutes = Math.max(0, Math.floor(msLeft / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
}

// Reloj que se actualiza cada 30 s para refrescar el tiempo restante.
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function WindowBanner({
  windowExpiresAt,
  now,
  isWhatsApp,
  onOpenTemplates,
  compact = false,
}: {
  windowExpiresAt: string | null;
  now: number;
  isWhatsApp: boolean;
  onOpenTemplates: () => void;
  compact?: boolean;
}) {
  const msLeft = windowExpiresAt ? new Date(windowExpiresAt).getTime() - now : 0;
  const open = msLeft > 0;
  const radius = compact ? "rounded-xl" : "rounded-[20px]";
  if (open) {
    return (
      <div className={`mb-3 ${radius} border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-700`}>
        Ventana de respuesta abierta: quedan {formatWindow(msLeft)} para responder con texto libre.
      </div>
    );
  }
  return (
    <div className={`mb-3 flex flex-wrap items-center justify-between gap-2 ${radius} border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800`}>
      <span>
        La ventana de 24 horas se cerro: Meta solo permite escribir con una plantilla aprobada. Podras escribir libremente cuando el
        contacto responda.
      </span>
      {isWhatsApp && (
        <button
          type="button"
          onClick={onOpenTemplates}
          className="rounded-xl bg-[#19b3bc] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#159ea7]"
        >
          Enviar plantilla
        </button>
      )}
    </div>
  );
}

export type TemplateOption = {
  id: string | null;
  name: string;
  status: string;
  statusLabel: string;
  categoryLabel: string;
  language: string;
  body: string;
  variableCount: number;
  rejectedReason: string | null;
};

type SentItem = Record<string, unknown>;

function render(body: string, params: string[]) {
  return body.replace(/\{\{(\d+)\}\}/g, (_all, index: string) => params[Number(index) - 1]?.trim() || `{{${index}}}`);
}

export function TemplateSendModal({
  conversationId,
  contactName,
  onClose,
  onSent,
}: {
  conversationId: string;
  contactName: string;
  onClose: () => void;
  onSent: (item: SentItem) => void;
}) {
  const [templates, setTemplates] = useState<TemplateOption[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<TemplateOption | null>(null);
  const [params, setParams] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const clientMessageId = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/chat-meta/templates", { credentials: "include", cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (!data.ok) setLoadError(data.error ?? "No se pudieron cargar las plantillas.");
        else setTemplates(data.items as TemplateOption[]);
      })
      .catch(() => !cancelled && setLoadError("No se pudieron cargar las plantillas."));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !sending) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  const approved = useMemo(() => (templates ?? []).filter((item) => item.status === "APPROVED"), [templates]);
  const waiting = (templates ?? []).length - approved.length;
  const complete = selected !== null && params.length === selected.variableCount && params.every((value) => value.trim());

  function choose(template: TemplateOption) {
    setSelected(template);
    setParams(Array.from({ length: template.variableCount }, () => ""));
    setSendError(null);
    clientMessageId.current = null;
  }

  async function send() {
    if (!selected || !complete) return;
    setSending(true);
    setSendError(null);
    try {
      const res = await fetch("/api/chat-meta/templates/send", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          templateName: selected.name,
          language: selected.language,
          params,
          clientMessageId: (clientMessageId.current ??= crypto.randomUUID()),
        }),
      });
      const data = await res.json();
      if (!data.ok || !data.item) {
        setSendError(data.error ?? "No se pudo enviar la plantilla.");
        return;
      }
      onSent(data.item as SentItem);
      onClose();
    } catch {
      setSendError("No se pudo enviar la plantilla.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Enviar plantilla de WhatsApp"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !sending) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-[28px] bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Enviar plantilla de WhatsApp</h2>
            <p className="text-xs text-slate-500">
              Para {contactName}. Las plantillas aprobadas permiten retomar una conversacion fuera de las 24 horas.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            aria-label="Cerrar"
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="grid min-h-0 flex-1 gap-0 overflow-hidden md:grid-cols-[1fr_1.1fr]">
          <div className="min-h-0 overflow-y-auto border-b border-slate-100 p-4 md:border-b-0 md:border-r">
            {loadError && <p className="rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{loadError}</p>}
            {!templates && !loadError && <p className="px-1 py-6 text-center text-xs text-slate-400">Cargando plantillas...</p>}
            {templates && approved.length === 0 && !loadError && (
              <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-500">
                <p className="font-medium text-slate-700">No hay plantillas aprobadas</p>
                <p className="mt-1">
                  Un administrador puede crearlas en Configuracion &gt; CRM. Meta las revisa antes de dejarlas usar.
                </p>
              </div>
            )}
            <ul className="space-y-2">
              {approved.map((template) => (
                <li key={`${template.name}-${template.language}`}>
                  <button
                    type="button"
                    onClick={() => choose(template)}
                    className={`w-full rounded-2xl border px-3 py-2.5 text-left transition ${
                      selected?.name === template.name && selected.language === template.language
                        ? "border-[#19b3bc] bg-[#19b3bc]/5"
                        : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-800">{template.name}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">{template.categoryLabel}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-500">{template.body}</p>
                  </button>
                </li>
              ))}
            </ul>
            {waiting > 0 && (
              <p className="mt-3 px-1 text-[11px] text-slate-400">
                {waiting} plantilla{waiting === 1 ? "" : "s"} en revision, rechazada{waiting === 1 ? "" : "s"} o pausada
                {waiting === 1 ? "" : "s"}: no se pueden enviar.
              </p>
            )}
          </div>

          <div className="min-h-0 overflow-y-auto p-4">
            {!selected ? (
              <p className="px-2 py-10 text-center text-xs text-slate-400">Elige una plantilla para ver la vista previa.</p>
            ) : (
              <div className="space-y-4">
                {selected.variableCount > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-slate-700">Completa las variables</p>
                    {params.map((value, index) => (
                      <label key={index} className="block">
                        <span className="text-[11px] text-slate-500">Variable {`{{${index + 1}}}`}</span>
                        <input
                          value={value}
                          maxLength={200}
                          onChange={(event) =>
                            setParams((current) => current.map((item, i) => (i === index ? event.target.value : item)))
                          }
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 outline-none focus:border-slate-300 focus:bg-white"
                        />
                      </label>
                    ))}
                  </div>
                )}
                <div>
                  <p className="mb-1 text-xs font-medium text-slate-700">Vista previa</p>
                  <div className="rounded-2xl bg-[#e7f6ee] p-3">
                    <div className="max-w-[92%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-sm leading-6 text-slate-700 shadow-sm">
                      {render(selected.body, params)}
                    </div>
                  </div>
                </div>
                {sendError && (
                  <p className="rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
                    {sendError}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-6 py-3">
          <p className="text-[11px] text-slate-400">Meta cobra cada plantilla a la cuenta de WhatsApp Business de la clinica.</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              className="rounded-2xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void send()}
              disabled={!complete || sending}
              className="rounded-2xl bg-[#19b3bc] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#159ea7] disabled:cursor-not-allowed disabled:bg-[#19b3bc]/45"
            >
              {sending ? "Enviando..." : "Enviar plantilla"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export type MessageAttachment = { index: number; type: string; mimeType: string | null; name: string | null };

const ATTACHMENT_NAMES: Record<string, string> = {
  image: "Imagen",
  audio: "Audio",
  video: "Video",
  document: "Documento",
  sticker: "Sticker",
};

// Adjuntos recibidos por WhatsApp: se descargan bajo demanda con el token de la sede (no se guardan en ZENSYA).
export function MessageAttachments({ messageId, attachments }: { messageId: string; attachments?: MessageAttachment[] }) {
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  if (!attachments?.length) return null;
  return (
    <div className="mb-1 space-y-1.5">
      {attachments.map((item) => {
        const src = `/api/chat-meta/media?messageId=${encodeURIComponent(messageId)}&index=${item.index}`;
        const label = item.name || ATTACHMENT_NAMES[item.type] || "Adjunto";
        if (failed[item.index]) {
          return (
            <p key={item.index} className="rounded-xl bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
              No se pudo abrir el adjunto (puede haber expirado o ser demasiado grande).
            </p>
          );
        }
        if (item.type === "image" || item.type === "sticker") {
          return (
            <a key={item.index} href={src} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt={label}
                loading="lazy"
                onError={() => setFailed((current) => ({ ...current, [item.index]: true }))}
                className="max-h-56 max-w-full rounded-xl"
              />
            </a>
          );
        }
        if (item.type === "audio") {
          return (
            <audio
              key={item.index}
              controls
              preload="none"
              src={src}
              onError={() => setFailed((current) => ({ ...current, [item.index]: true }))}
              className="h-9 max-w-full"
            />
          );
        }
        return (
          <a
            key={item.index}
            href={src}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-black/10 px-2.5 py-1.5 text-xs font-medium underline-offset-2 hover:underline"
          >
            {label} (abrir)
          </a>
        );
      })}
    </div>
  );
}
