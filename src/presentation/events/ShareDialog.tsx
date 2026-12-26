"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarHeart, Check, Copy, Mail, MessageCircle, Sparkles, Tag, X } from "lucide-react";
import { buildPromotionMessage, buildShareMessage, dayLabel } from "@/lib/events/format";
import { btnClass, zs } from "@/presentation/ui/zs";
import Confetti from "./Confetti";
import MassSendDialog from "./MassSendDialog";
import Modal from "./Modal";
import WhatsAppInvite from "./WhatsAppInvite";
import { eventUrl, promotionUrl, type MassStatus, type Shareable } from "./types";

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

type SentItem = { id: string; total: number; sent: number; failed: number; status: string; createdAt: string };

/**
 * "Todo listo. ¡Ahora comparte tu evento!" (como Discord, con confeti al crearlo): el link, un mensaje
 * listo para copiar y, debajo, el envío por correo a pacientes si la sede lo tiene activado.
 */
export default function ShareDialog({
  target,
  celebrate,
  clinicName,
  massStatus,
  doctors,
  onClose,
}: {
  target: Shareable | null;
  celebrate: boolean;
  clinicName: string;
  massStatus: MassStatus | null;
  doctors: { id: string; name: string }[];
  onClose: () => void;
}) {
  const isEvent = target?.kind === "event";
  const url = target ? (target.kind === "event" ? eventUrl(target.item.slug) : promotionUrl(target.item.slug)) : "";

  const generated = useMemo(() => {
    if (!target) return "";
    if (target.kind === "event") {
      const e = target.item;
      const date = e.next ?? { startAt: e.startAt, endAt: e.endAt };
      return buildShareMessage({
        title: e.title,
        description: e.description,
        startAt: new Date(date.startAt),
        endAt: new Date(date.endAt),
        frequency: e.frequency,
        locationLabel: e.location === "CLINIC" ? [e.boxName, clinicName].filter(Boolean).join(" · ") : e.locationLabel,
        url,
        capacity: e.capacity,
      });
    }
    const p = target.item;
    return buildPromotionMessage({
      title: p.title,
      description: p.description,
      highlight: p.highlight,
      validUntil: p.validUntil ? new Date(p.validUntil) : null,
      url,
      clinicName,
    });
  }, [target, url, clinicName]);

  const [message, setMessage] = useState(generated);
  const [copied, setCopied] = useState<"link" | "message" | null>(null);
  const [burst, setBurst] = useState(0);
  const [massOpen, setMassOpen] = useState(false);
  const [history, setHistory] = useState<SentItem[]>([]);

  useEffect(() => {
    setMessage(generated);
    setCopied(null);
  }, [generated]);

  useEffect(() => {
    if (target && celebrate) setBurst((b) => b + 1);
  }, [target, celebrate]);

  const loadHistory = useCallback(() => {
    if (!target || !massStatus?.canRun) return setHistory([]);
    const param = target.kind === "event" ? `eventId=${target.item.id}` : `promotionId=${target.item.id}`;
    fetch(`/api/mass-sends?${param}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setHistory(j.ok ? j.items : []))
      .catch(() => setHistory([]));
  }, [target, massStatus?.canRun]);

  useEffect(() => {
    setMassOpen(false);
    loadHistory();
  }, [loadHistory]);

  const copy = async (what: "link" | "message") => {
    if (await copyText(what === "link" ? url : message)) {
      setCopied(what);
      window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 2200);
    }
  };

  const noun = isEvent ? "evento" : "promoción";
  const Icon = isEvent ? CalendarHeart : Tag;

  return (
    <>
      <Confetti burst={burst} />
      <Modal open={Boolean(target) && !massOpen} onClose={onClose} label={`Compartir ${noun}`} width={520}>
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
              <Icon className="h-7 w-7" strokeWidth={1.8} />
              <Sparkles className="absolute -right-2 -top-1 h-5 w-5 text-accent-strong" />
            </span>
            <h2 className="mt-4 font-display text-[22px] font-bold tracking-[-0.4px] text-slate-900">
              {celebrate ? `Todo listo. ¡Ahora comparte tu ${noun}!` : `Comparte tu ${noun}`}
            </h2>
            <p className="mt-1.5 max-w-[380px] text-[14px] leading-relaxed text-slate-600">
              {isEvent
                ? `Copia el enlace para que tus pacientes se inscriban. Lleva directo a la página de inscripción de «${target?.item.title}».`
                : `Copia el enlace: lleva a la página de «${target?.item.title}», con el botón para reservar hora.`}
            </p>
          </div>

          <div className="mt-5 flex items-center gap-2 rounded-2xl border border-white/80 bg-white/70 p-1.5 pl-4 shadow-[inset_0_1px_2px_rgba(13,27,42,.06)]">
            <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 bg-transparent text-[14px] text-slate-800 outline-none" aria-label={`Enlace de la ${noun}`} />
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
            <textarea id="share-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={9} className={`${zs.input} resize-y text-[14px] leading-relaxed`} />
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

          {massStatus?.canRun && target ? (
            <WhatsAppInvite key={target.item.id} param={isEvent ? `eventId=${target.item.id}` : `promotionId=${target.item.id}`} message={message} />
          ) : null}

          {massStatus?.canRun ? (
            <div className="mt-5 rounded-2xl border border-white/80 bg-white/60 p-4">
              <p className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
                <Mail className="h-4 w-4 text-accent-strong" /> Enviar a pacientes
              </p>
              {massStatus.enabled ? (
                <>
                  <p className="mt-1 text-[13px] leading-relaxed text-slate-600">
                    Por correo, a los pacientes que elijas entre quienes aceptaron recibir comunicaciones ({massStatus.patients.emailable}).
                  </p>
                  <button type="button" onClick={() => setMassOpen(true)} className={btnClass("primary", "sm", "mt-3")}>
                    <Mail className="h-4 w-4" /> Elegir pacientes y enviar
                  </button>
                </>
              ) : (
                <p className="mt-1 text-[13px] leading-relaxed text-slate-600">
                  Los correos a muchas personas están apagados en esta sede.{" "}
                  {massStatus.isAdmin ? (
                    <Link href="/configuracion/promociones" className="font-semibold text-accent-strong underline underline-offset-2">
                      Prenderlos en Configuración
                    </Link>
                  ) : "Pídele a administración que los prenda."}
                </p>
              )}
              {history.length ? (
                <ul className="mt-3 space-y-1 border-t border-slate-900/[0.06] pt-3 text-[12.5px] text-slate-600">
                  {history.slice(0, 3).map((h) => (
                    <li key={h.id}>
                      Enviado {dayLabel(new Date(h.createdAt))} a {h.sent} de {h.total} {h.total === 1 ? "paciente" : "pacientes"}
                      {h.failed ? ` · ${h.failed} no se pudieron enviar` : ""}
                      {h.status === "SENDING" ? " · quedó a medias" : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      </Modal>

      {massStatus ? (
        <MassSendDialog
          target={massOpen ? target : null}
          initialMessage={message}
          clinicName={clinicName}
          status={massStatus}
          doctors={doctors}
          onClose={() => setMassOpen(false)}
          onSent={loadHistory}
        />
      ) : null}
    </>
  );
}
