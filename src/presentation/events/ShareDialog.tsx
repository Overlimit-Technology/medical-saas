"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarHeart, Check, Copy, MessageCircle, Sparkles, X } from "lucide-react";
import { buildShareMessage } from "@/lib/events/format";
import { btnClass, zs } from "@/presentation/ui/zs";
import Confetti from "./Confetti";
import Modal from "./Modal";
import { eventUrl, type EventItem } from "./types";

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * "Todo listo. ¡Ahora comparte tu evento!" (como Discord, con confeti al crearlo): el link de
 * inscripción y un mensaje listo para copiar y pegar en WhatsApp, Instagram o un correo.
 */
export default function ShareDialog({
  event,
  celebrate,
  clinicName,
  onClose,
}: {
  event: EventItem | null;
  celebrate: boolean;
  clinicName: string;
  onClose: () => void;
}) {
  const url = event ? eventUrl(event.slug) : "";
  const generated = useMemo(() => {
    if (!event) return "";
    const date = event.next ?? { startAt: event.startAt, endAt: event.endAt };
    return buildShareMessage({
      title: event.title,
      description: event.description,
      startAt: new Date(date.startAt),
      endAt: new Date(date.endAt),
      frequency: event.frequency,
      locationLabel: event.location === "CLINIC" ? [event.boxName, clinicName].filter(Boolean).join(" · ") : event.locationLabel,
      url,
      capacity: event.capacity,
    });
  }, [event, url, clinicName]);

  const [message, setMessage] = useState(generated);
  const [copied, setCopied] = useState<"link" | "message" | null>(null);
  const [burst, setBurst] = useState(0);

  useEffect(() => {
    setMessage(generated);
    setCopied(null);
  }, [generated]);

  useEffect(() => {
    if (event && celebrate) setBurst((b) => b + 1);
  }, [event, celebrate]);

  const copy = async (what: "link" | "message") => {
    if (await copyText(what === "link" ? url : message)) {
      setCopied(what);
      window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 2200);
    }
  };

  return (
    <>
      <Confetti burst={burst} />
      <Modal open={Boolean(event)} onClose={onClose} label="Compartir evento" width={520}>
        <div className="relative overflow-y-auto px-6 pb-6 pt-7 max-sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full text-slate-500 transition hover:bg-slate-900/[0.06] hover:text-slate-900"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="flex flex-col items-center text-center">
            <span className="relative grid h-14 w-14 place-items-center rounded-full bg-accent text-on-accent shadow-[0_10px_30px_-8px_rgb(var(--rd-accent)/.7)]">
              <CalendarHeart className="h-7 w-7" strokeWidth={1.8} />
              <Sparkles className="absolute -right-2 -top-1 h-5 w-5 text-accent-strong" />
            </span>
            <h2 className="mt-4 font-display text-[22px] font-bold tracking-[-0.4px] text-slate-900">
              {celebrate ? "Todo listo. ¡Ahora comparte tu evento!" : "Comparte tu evento"}
            </h2>
            <p className="mt-1.5 max-w-[380px] text-[14px] leading-relaxed text-slate-600">
              Copia el enlace para que tus pacientes se inscriban. Lleva directo a la página de inscripción de «{event?.title}».
            </p>
          </div>

          <div className="mt-5 flex items-center gap-2 rounded-2xl border border-white/80 bg-white/70 p-1.5 pl-4 shadow-[inset_0_1px_2px_rgba(13,27,42,.06)]">
            <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 bg-transparent text-[14px] text-slate-800 outline-none" aria-label="Enlace del evento" />
            <button type="button" onClick={() => void copy("link")} className={btnClass("primary", "sm", "shrink-0 px-4")}>
              {copied === "link" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied === "link" ? "Copiado" : "Copiar"}
            </button>
          </div>

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <label htmlFor="share-message" className={zs.label}>Mensaje para compartir</label>
              {message !== generated ? (
                <button type="button" onClick={() => setMessage(generated)} className="text-[12px] font-medium text-slate-500 hover:text-slate-900">
                  Volver al original
                </button>
              ) : null}
            </div>
            <textarea
              id="share-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={9}
              className={`${zs.input} resize-y font-[inherit] text-[14px] leading-relaxed`}
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void copy("message")} className={btnClass("ghost", "sm")}>
                {copied === "message" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied === "message" ? "Mensaje copiado" : "Copiar mensaje"}
              </button>
              <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className={btnClass("quiet", "sm")}>
                <MessageCircle className="h-4 w-4" /> Enviar por WhatsApp
              </a>
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
}
