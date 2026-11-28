"use client";

import { useEffect, useMemo, useState } from "react";
import { trackPublic } from "./track";
import { Building2, CalendarCheck, CalendarDays, CalendarPlus, Clock, Loader2, MapPin, Repeat, UserRound, Users } from "lucide-react";
import { capitalize, longDateLabel, timeRangeLabel } from "@/lib/events/format";
import { cn } from "@/presentation/ui/cn";

export type PublicEventData = {
  event: {
    title: string;
    description: string;
    coverUrl: string | null;
    location: "CLINIC" | "OTHER";
    locationLabel: string;
    frequency: string;
    frequencyLabel: string;
    hostName: string | null;
    capacity: number | null;
    cancelled: boolean;
    over: boolean;
  };
  clinic: { name: string; city: string; phone: string | null; logoUrl: string | null; brandColor: string | null };
  occurrences: { startAt: string; endAt: string; spotsLeft: number | null; full: boolean }[];
};

const inputClass =
  "h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[15px] text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent";

function Linkified({ text }: { text: string }) {
  return (
    <>
      {text.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-accent-strong underline underline-offset-2">
            {part}
          </a>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

/** Página pública de un evento: la info, las próximas fechas con sus cupos y el formulario de inscripción. */
export default function PublicEvent({ slug, data, source }: { slug: string; data: PublicEventData; source: string | null }) {
  const { event, clinic, occurrences } = data;
  const [selected, setSelected] = useState<string>(() => (occurrences.find((o) => !o.full) ?? occurrences[0])?.startAt ?? "");
  const [form, setForm] = useState({ firstName: "", lastName: "", run: "", phone: "", email: "", consent: false, communications: false, website: "" });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<{ status: "REGISTERED" | "WAITLIST"; startAt: string; endAt: string } | null>(null);

  const chosen = useMemo(() => occurrences.find((o) => o.startAt === selected) ?? null, [occurrences, selected]);

  // Visita para la medición de campañas (por qué canal llegó).
  useEffect(() => {
    trackPublic("event", slug, "view", source);
  }, [slug, source]);
  const closed = event.cancelled || occurrences.length === 0;
  const LocIcon = event.location === "CLINIC" ? Building2 : MapPin;

  const submit = async () => {
    setFormError(null);
    if (!chosen) return setFormError("Elige una fecha.");
    if (!form.consent) return setFormError("Para inscribirte, acepta el uso de tus datos.");
    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/events/${slug}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, occurrenceAt: chosen.startAt, waitlist: chosen.full, source }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No pudimos completar la inscripción.");
      setDone({ status: json.status, startAt: json.startAt, endAt: json.endAt });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "No pudimos completar la inscripción.");
    } finally {
      setSubmitting(false);
    }
  };

  const header = (
    <div className="flex items-center gap-2.5">
      {clinic.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={clinic.logoUrl} alt="" className="h-9 w-9 rounded-full bg-surface object-contain p-1 shadow-sm" />
      ) : (
        <span className="grid h-9 w-9 place-items-center rounded-full bg-accent text-[13px] font-bold text-on-accent">{clinic.name.slice(0, 1)}</span>
      )}
      <div className="min-w-0">
        <p className="truncate text-[14px] font-semibold text-ink">{clinic.name}</p>
        {clinic.city ? <p className="truncate text-[12px] text-ink-3">{clinic.city}</p> : null}
      </div>
    </div>
  );

  if (done) {
    const start = new Date(done.startAt);
    const end = new Date(done.endAt);
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 px-4 py-10">
        {header}
        <div className="rounded-3xl border border-success/30 bg-surface p-7 text-center shadow-sm">
          <CalendarCheck className="mx-auto h-11 w-11 text-success" />
          <h1 className="mt-3 text-xl font-semibold text-ink">{done.status === "WAITLIST" ? "Quedaste en la lista de espera" : "¡Listo, quedaste inscrito!"}</h1>
          <p className="mt-2 text-[15px] font-medium text-ink">{event.title}</p>
          <p className="text-[15px] text-ink">
            {capitalize(longDateLabel(start))}, de {timeRangeLabel(start, end)}
          </p>
          {event.locationLabel ? <p className="text-[14px] text-ink-2">{event.locationLabel}</p> : null}
          <p className="mt-4 rounded-xl bg-surface-2 p-3 text-[13px] text-ink-2">
            {done.status === "WAITLIST"
              ? `Si se libera un cupo, ${clinic.name} te avisa.`
              : form.email
                ? `Te enviamos la confirmación a ${form.email}. Si no puedes asistir, avísale a ${clinic.name}${clinic.phone ? ` al ${clinic.phone}` : ""}.`
                : `Si no puedes asistir, avísale a ${clinic.name}${clinic.phone ? ` al ${clinic.phone}` : ""} para liberar tu cupo.`}
          </p>
          {done.status === "REGISTERED" ? (
            <a
              href={`/api/public/events/${slug}/ics?at=${encodeURIComponent(done.startAt)}`}
              className="mt-4 inline-flex h-11 items-center gap-2 rounded-full border border-accent px-5 text-[14px] font-semibold text-accent-strong transition hover:bg-accent hover:text-on-accent"
            >
              <CalendarPlus className="h-4 w-4" /> Agregar a mi calendario
            </a>
          ) : null}
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-4 px-4 py-8">
      {header}

      <article className="overflow-hidden rounded-3xl border border-line bg-surface shadow-sm">
        {event.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={event.coverUrl} alt="" className="aspect-[5/2] w-full object-cover" />
        ) : null}
        <div className="p-6 max-sm:p-5">
          <p className="flex items-center gap-1.5 text-[14px] font-semibold text-accent-strong">
            <CalendarDays className="h-4 w-4" />
            {event.cancelled
              ? "Evento cancelado"
              : occurrences[0]
                ? `${capitalize(longDateLabel(new Date(occurrences[0].startAt)))} · ${timeRangeLabel(new Date(occurrences[0].startAt), new Date(occurrences[0].endAt))}`
                : "Este evento ya terminó"}
          </p>
          <h1 className={cn("mt-2 text-[26px] font-bold leading-tight tracking-tight text-ink", event.cancelled && "line-through decoration-ink-3")}>{event.title}</h1>
          <ul className="mt-3 space-y-1.5 text-[14px] text-ink-2">
            {event.frequency !== "NONE" ? <li className="flex items-center gap-2"><Repeat className="h-4 w-4 text-ink-3" />{event.frequencyLabel}</li> : null}
            {event.locationLabel ? (
              <li className="flex items-start gap-2"><LocIcon className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" /><span><Linkified text={event.locationLabel} /></span></li>
            ) : null}
            {event.hostName ? <li className="flex items-center gap-2"><UserRound className="h-4 w-4 text-ink-3" />Con {event.hostName}</li> : null}
            {event.capacity ? <li className="flex items-center gap-2"><Users className="h-4 w-4 text-ink-3" />Cupos limitados: {event.capacity} por fecha</li> : null}
          </ul>
          {event.description ? (
            <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-ink"><Linkified text={event.description} /></p>
          ) : null}
        </div>
      </article>

      {closed ? (
        <section className="rounded-3xl border border-line bg-surface p-6 text-center shadow-sm">
          <p className="text-[15px] font-semibold text-ink">{event.cancelled ? "Este evento fue cancelado." : "Ya no hay fechas disponibles para inscribirse."}</p>
          <p className="mt-1 text-[13.5px] text-ink-2">Escríbele a {clinic.name}{clinic.phone ? ` al ${clinic.phone}` : ""} si tienes dudas.</p>
        </section>
      ) : (
        <section className="relative rounded-3xl border border-line bg-surface p-6 shadow-sm max-sm:p-5">
          <h2 className="text-[17px] font-semibold text-ink">Inscríbete</h2>

          {occurrences.length > 1 ? (
            <div className="mt-3">
              <p className="text-[13px] font-medium text-ink-2">Elige la fecha</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Fecha del evento">
                {occurrences.map((o) => {
                  const start = new Date(o.startAt);
                  const active = o.startAt === selected;
                  return (
                    <button
                      key={o.startAt}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setSelected(o.startAt)}
                      className={cn(
                        "flex flex-col rounded-2xl border px-3.5 py-2.5 text-left transition",
                        active ? "border-accent bg-accent-mist ring-2 ring-accent/30" : "border-line bg-surface hover:border-accent/60"
                      )}
                    >
                      <span className="text-[14px] font-semibold text-ink">{capitalize(longDateLabel(start))}</span>
                      <span className="flex items-center gap-1.5 text-[12.5px] text-ink-2">
                        <Clock className="h-3 w-3" />
                        {timeRangeLabel(start, new Date(o.endAt))}
                        {o.spotsLeft != null ? (
                          <span className={cn("ml-auto font-semibold", o.full ? "text-warning" : "text-success")}>
                            {o.full ? "Lista de espera" : `${o.spotsLeft} ${o.spotsLeft === 1 ? "cupo" : "cupos"}`}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : chosen?.spotsLeft != null ? (
            <p className={cn("mt-1 text-[13.5px] font-medium", chosen.full ? "text-warning" : "text-success")}>
              {chosen.full ? "No quedan cupos: puedes anotarte en la lista de espera." : `Quedan ${chosen.spotsLeft} ${chosen.spotsLeft === 1 ? "cupo" : "cupos"}.`}
            </p>
          ) : null}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label htmlFor="ev-first" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              Nombre
              <input id="ev-first" autoComplete="given-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className={inputClass} />
            </label>
            <label htmlFor="ev-last" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              Apellido
              <input id="ev-last" autoComplete="family-name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className={inputClass} />
            </label>
            <label htmlFor="ev-run" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              RUT
              <input id="ev-run" placeholder="12.345.678-5" value={form.run} onChange={(e) => setForm({ ...form, run: e.target.value })} className={inputClass} />
            </label>
            <label htmlFor="ev-phone" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              Teléfono
              <input id="ev-phone" type="tel" autoComplete="tel" placeholder="+56 9 1234 5678" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass} />
            </label>
            <label htmlFor="ev-email" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2 sm:col-span-2">
              Correo (opcional, para enviarte la confirmación)
              <input id="ev-email" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} />
            </label>
          </div>

          {/* Campo trampa para bots: invisible para personas. */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label htmlFor="ev-website">No completar</label>
            <input id="ev-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
          </div>

          <label htmlFor="ev-consent" className="mt-4 flex cursor-pointer items-start gap-2.5 text-[13px] text-ink-2">
            <input id="ev-consent" type="checkbox" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[rgb(var(--rd-accent-strong))]" />
            Acepto que {clinic.name} use mis datos para gestionar esta inscripción y contactarme.
          </label>
          <label htmlFor="ev-communications" className="mt-3 flex cursor-pointer items-start gap-2.5 text-[13px] text-ink-2">
            <input id="ev-communications" type="checkbox" checked={form.communications} onChange={(e) => setForm({ ...form, communications: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[rgb(var(--rd-accent-strong))]" />
            <span>
              Quiero recibir novedades y próximos eventos de {clinic.name} por correo o WhatsApp. <span className="text-ink-3">(Opcional, puedes cambiarlo cuando quieras.)</span>
            </span>
          </label>

          {formError ? <p className="mt-3 rounded-xl bg-danger-soft px-4 py-2.5 text-[13px] text-danger" role="alert">{formError}</p> : null}

          <button
            type="button"
            onClick={() => void submit()}
            disabled={submitting || !chosen}
            className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-6 text-[15px] font-semibold text-on-accent transition hover:brightness-95 disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {chosen?.full ? "Anotarme en la lista de espera" : "Inscribirme"}
          </button>
        </section>
      )}
    </main>
  );
}
