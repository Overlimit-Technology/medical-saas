"use client";

import { useEffect, useRef, useState } from "react";
import type { InboxConversation, InboxMessage } from "@/domain/messaging/entities";
import { firstMessageTitle } from "@/lib/chat/firstMessages";
import { CheckIcon, DoubleCheckIcon, DownloadIcon, ImageIcon, PauseIcon, PlayIcon, TemplateIcon } from "./icons";
import { bodyText, formatBytes, formatDuration, mediaUrl, timeOf } from "./format";

const BARS = [8, 14, 20, 12, 24, 18, 10, 22, 26, 16, 12, 20, 28, 18, 10, 14, 22, 16, 8, 12, 18, 24, 14, 10, 16, 20, 12, 8];
const STATUS_TEXT: Record<string, string> = { SENT: "Enviado", DELIVERED: "Entregado", READ: "Leído", FAILED: "No enviado", QUEUED: "Enviando" };

function AudioAttachment({ src, duration, label }: { src: string | null; duration: number | null; label: string }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => () => audio.current?.pause(), []);

  const toggle = async () => {
    if (!src) return;
    if (!audio.current) {
      audio.current = new Audio(src);
      audio.current.onended = () => setPlaying(false);
      audio.current.onerror = () => {
        setPlaying(false);
        setError(true);
      };
    }
    if (playing) {
      audio.current.pause();
      setPlaying(false);
    } else {
      try {
        await audio.current.play();
        setPlaying(true);
      } catch {
        setError(true);
      }
    }
  };

  return (
    <div className="aud">
      <button type="button" className="aud-btn" aria-label={playing ? "Pausar mensaje de voz" : `Reproducir ${label}`} onClick={toggle} disabled={!src}>
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <div className={playing ? "wave on" : "wave"} aria-hidden="true">
        {BARS.map((height, index) => (
          <span key={index} style={{ height }} />
        ))}
      </div>
      <span className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>{error ? "No disponible" : formatDuration(duration)}</span>
    </div>
  );
}

function SaveToRecord({ onClick, name }: { onClick: () => void; name: string }) {
  return (
    <button type="button" className="btn" onClick={onClick} aria-label={`Guardar ${name} en la ficha del paciente`}>
      Guardar en ficha
    </button>
  );
}

export default function MessageBubble({
  message,
  conversation,
  onOpenFile,
  onSaveToRecord,
  onRetry,
}: {
  message: InboxMessage;
  conversation: InboxConversation;
  onOpenFile: (url: string, mime?: string | null, name?: string | null) => void;
  onSaveToRecord?: (message: InboxMessage, index: number) => void;
  onRetry?: (m: InboxMessage) => void;
}) {
  if (message.direction === "SYSTEM") {
    return (
      <div className="mrow center">
        <span className="msys">{message.text}</span>
      </div>
    );
  }
  const out = message.direction === "OUTBOUND";
  const who = out ? message.senderLabel || "Clínica" : conversation.contact.displayName;
  const text = bodyText(message);
  const status = out ? message.status : null;
  // 2.1 (b): solo lo que envió el contacto se puede guardar en su ficha.
  const canSave = !out && Boolean(onSaveToRecord);

  return (
    <div className={out ? "mrow out" : "mrow"}>
      <div className={out ? "bub b-out" : "bub b-in"}>
        <span className="sr">{out ? `Enviado por ${who}.` : `Recibido de ${who}.`}</span>
        {message.templateName && (
          <span className="tpl-tag">
            <TemplateIcon />
            {firstMessageTitle(message.templateName)}
          </span>
        )}
        {message.attachments.map((attachment) => {
          const url = attachment.viewable ? mediaUrl(message, attachment.index) : null;
          if (attachment.type === "image" || attachment.type === "sticker") {
            return url ? (
              <div key={attachment.index} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="img-real" src={url} alt={text ? `Foto: ${text}` : `Foto enviada por ${who}`} loading="lazy" />
                <span className="img-actions">
                  <button type="button" className="btn" onClick={() => onOpenFile(url, attachment.mimeType || "image/jpeg", attachment.name ?? "Foto")}>
                    Ver foto
                  </button>
                  {canSave && <SaveToRecord name="la foto" onClick={() => onSaveToRecord?.(message, attachment.index)} />}
                </span>
              </div>
            ) : (
              <div key={attachment.index} className="img-ph" role="img" aria-label="Foto (no disponible para abrir)">
                <ImageIcon />
                <span>Foto{attachment.size ? ` · ${formatBytes(attachment.size)}` : ""}</span>
              </div>
            );
          }
          if (attachment.type === "audio") {
            return (
              <div key={attachment.index} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <AudioAttachment src={url} duration={attachment.durationSec} label={`mensaje de voz de ${formatDuration(attachment.durationSec)}`} />
                {canSave && url && (
                  <span className="img-actions">
                    <SaveToRecord name="el audio" onClick={() => onSaveToRecord?.(message, attachment.index)} />
                  </span>
                )}
              </div>
            );
          }
          const name = attachment.name ?? (attachment.type === "video" ? "video" : "documento");
          return (
            <div key={attachment.index} className="doc">
              <span className="doc-ic" aria-hidden="true">{attachment.mimeType === "application/pdf" ? "PDF" : attachment.type === "video" ? "VID" : "DOC"}</span>
              <span style={{ minWidth: 0, flex: 1 }}>
                <span className="doc-n">{name}</span>
                <span className="doc-s">{[attachment.mimeType === "application/pdf" ? "PDF" : null, formatBytes(attachment.size)].filter(Boolean).join(" · ") || "Archivo"}</span>
              </span>
              {url && (
                <button type="button" className="btn icon-b" aria-label={`Abrir ${name}`} onClick={() => onOpenFile(url, attachment.mimeType, name)}>
                  <DownloadIcon />
                </button>
              )}
              {url && canSave && <SaveToRecord name={name} onClick={() => onSaveToRecord?.(message, attachment.index)} />}
            </div>
          );
        })}
        {text && <p className="btext" data-pii>{text}</p>}
        <div className="bmeta">
          {out && message.senderLabel && (
            <>
              <span>{message.senderLabel}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span className="mono">{timeOf(message.createdAt)}</span>
          {status === "SENT" && (
            <span className="tick" title="Enviado">
              <CheckIcon />
            </span>
          )}
          {status === "QUEUED" && <span className="tick" title="Enviando">…</span>}
          {(status === "DELIVERED" || status === "READ") && (
            <span className={status === "READ" ? "tick read" : "tick"} title={STATUS_TEXT[status]}>
              <DoubleCheckIcon />
            </span>
          )}
          {status === "FAILED" && (
            <span className="tick fail" title={message.errorMessage ?? "No enviado"}>
              No enviado
            </span>
          )}
          {status && <span className="sr">{STATUS_TEXT[status] ?? ""}</span>}
        </div>
        {status === "FAILED" && message.errorMessage && <span className="hint" style={{ color: "var(--danger-fg)" }}>{message.errorMessage}</span>}
        {status === "FAILED" && onRetry && message.text && !message.attachments.length && !message.templateName ? (
          <button type="button" className="chip" style={{ alignSelf: "flex-end", minHeight: 26, marginTop: 4 }} onClick={() => onRetry(message)}>
            Reintentar
          </button>
        ) : null}
      </div>
    </div>
  );
}
