"use client";

import { useEffect, useMemo, useState } from "react";
import { MANDATORY_CONSENT_LABEL, marketingConsentLabel } from "@/lib/consent/consent";
import { Select } from "@/presentation/ui";
import { BellRing, CalendarCheck, Clock, MapPin, Phone, Send, Sparkles, Users } from "lucide-react";
import { isValidRun } from "@/lib/run";
import ImageViewerOverlay from "@/presentation/common/ImageViewerOverlay";

type Doctor = { id: string; name: string; specialty: string };
type ClinicInfo = {
  name: string;
  address: string | null;
  phone: string | null;
  openingTime: string;
  closingTime: string;
  slotMinutes: number;
};
type Slot = {
  doctorId: string;
  date: string;
  time: string;
  startAt: string;
  endAt: string;
  doctorName?: string;
};
type ChatMessage = { role: "user" | "assistant"; text: string };
/** F-017: cupo de una sesión grupal que la sede ofrece en línea. */
type GroupOffer = { id: string; title: string; doctorName: string; startAt: string; endAt: string; seatsLeft: number };
type Deposit = { checkoutUrl: string; amount: number; holdMinutes: number; expiresAt: string };
type Confirmation = { when: string; doctorName: string; clinicName: string; deposit?: Deposit | null };
type DepositOptions = { holdMinutes: number; treatments: Array<{ id: string; name: string; deposit: number }> };
const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;

/** Fecha de hoy en Chile (YYYY-MM-DD) y suma de días sobre ese formato. */
const chileToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());
const plusDays = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

function formatDay(date: string) {
  // Se usa mediodia para que la fecha no cambie por zona horaria.
  return new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long" }).format(
    new Date(`${date}T12:00:00`)
  );
}

/** Fecha y hora de una sesión grupal en hora de Chile («martes 15 de diciembre, 18:00 a 19:00»). */
function groupWhen(g: GroupOffer) {
  const tz = { timeZone: "America/Santiago" } as const;
  const day = new Intl.DateTimeFormat("es-CL", { ...tz, weekday: "long", day: "numeric", month: "long" }).format(new Date(g.startAt));
  const hm = (iso: string) => new Intl.DateTimeFormat("es-CL", { ...tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  const text = `${day}, ${hm(g.startAt)} a ${hm(g.endAt)}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function groupByDay(slots: Slot[]) {
  const groups = new Map<string, Slot[]>();
  for (const slot of slots) {
    const list = groups.get(slot.date) ?? [];
    list.push(slot);
    groups.set(slot.date, list);
  }
  return Array.from(groups.entries());
}

/** PA01: campaña (`c`) y `utm_*` del enlace con que llegó la persona, para medir campañas (FI01). */
function bookingOrigin() {
  if (typeof window === "undefined") return undefined;
  const q = new URLSearchParams(window.location.search);
  const pick = (k: string) => q.get(k)?.trim().slice(0, 120) || undefined;
  const o = { campaign: pick("c"), utmSource: pick("utm_source"), utmMedium: pick("utm_medium"), utmCampaign: pick("utm_campaign") };
  return Object.values(o).some(Boolean) ? o : undefined;
}

export default function PublicBooking({ bookingKey }: { bookingKey: string }) {
  const api = `/api/public/booking/${encodeURIComponent(bookingKey)}`;

  const [clinic, setClinic] = useState<ClinicInfo | null>(null);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [asking, setAsking] = useState(false);

  const [manualDoctor, setManualDoctor] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [selected, setSelected] = useState<Slot | null>(null);
  // F-109: el texto del consentimiento se lee encima del formulario (no en otra pestaña) y lo escrito no se pierde.
  const [consentOpen, setConsentOpen] = useState(false);
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    run: "",
    phone: "",
    email: "",
    consent: false,
    website: "",
    communications: false,
  });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  // F-016: «Avísame si se libera una hora» (si el plan de la sede incluye la lista de espera).
  const [waitlistEnabled, setWaitlistEnabled] = useState(false);
  // 3.2: abono por tratamiento.
  const [deposits, setDeposits] = useState<DepositOptions | null>(null);
  const [treatmentId, setTreatmentId] = useState("");
  const [searched, setSearched] = useState(false);
  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const [wl, setWl] = useState({ from: "", to: "", pref: "any" as "any" | "morning" | "afternoon" });
  const [waitlisted, setWaitlisted] = useState<{ doctorName: string | null; clinicName: string } | null>(null);
  // F-017: sesiones grupales con cupos.
  const [groups, setGroups] = useState<GroupOffer[]>([]);
  const [groupSel, setGroupSel] = useState<GroupOffer | null>(null);

  const doctorName = useMemo(() => new Map(doctors.map((doctor) => [doctor.id, doctor.name])), [doctors]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`${api}/info`);
        const json = await res.json();
        if (!json.ok) throw new Error(json.error ?? "La reserva no esta disponible.");
        if (!cancelled) {
          setClinic(json.clinic);
          setDoctors(json.doctors);
          setWaitlistEnabled(json.waitlist === true);
          setDeposits(json.deposits ?? null);
        }
        // F-017: si falla, la página sigue funcionando con horas sueltas.
        const g = await fetch(`${api}/grupos`).then((r) => r.json()).catch(() => null);
        if (!cancelled && g?.ok && Array.isArray(g.sessions)) setGroups(g.sessions);
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "La reserva no esta disponible.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  const loadManualSlots = async (doctorId: string) => {
    setSlotsLoading(true);
    setMessage(null);
    setSlots([]);
    try {
      const query = new URLSearchParams({ days: "7" });
      // F-017: sin profesional elegido, cada hora sale una vez y al reservar se asigna quien esté libre.
      query.set("doctorId", doctorId || "any");
      const res = await fetch(`${api}/slots?${query.toString()}`);
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "No se pudieron cargar las horas.");
      const list = (json.slots as Slot[]).slice(0, 60);
      setSlots(list);
      setSearched(true);
      if (list.length === 0) setMessage("No hay horas disponibles en los próximos días.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "No se pudieron cargar las horas.");
    } finally {
      setSlotsLoading(false);
    }
  };

  const ask = async () => {
    const text = input.trim();
    if (!text || asking) return;

    const next: ChatMessage[] = [...messages, { role: "user", text }];
    setMessages(next);
    setInput("");
    setAsking(true);
    setMessage(null);
    setSlots([]);

    try {
      const res = await fetch(`${api}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "El asistente no pudo responder.");
      setMessages([...next, { role: "assistant", text: json.reply }]);
      setSlots(json.slots as Slot[]);
    } catch (err) {
      setMessages([
        ...next,
        {
          role: "assistant",
          text: err instanceof Error ? err.message : "El asistente no pudo responder. Elige la hora manualmente.",
        },
      ]);
    } finally {
      setAsking(false);
    }
  };

  const submit = async () => {
    if (!selected) return;
    setFormError(null);

    if (form.firstName.trim().length < 2 || form.lastName.trim().length < 2) {
      setFormError("Ingresa tu nombre y apellido.");
      return;
    }
    if (!isValidRun(form.run)) {
      setFormError("El RUN no es válido. Revisa el número y el dígito verificador.");
      return;
    }
    if (!form.consent) {
      setFormError("Debes aceptar el uso de tus datos para reservar.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${api}/book`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId: selected.doctorId,
          startAt: selected.startAt,
          firstName: form.firstName,
          lastName: form.lastName,
          run: form.run,
          phone: form.phone,
          email: form.email,
          consent: form.consent,
          communications: form.communications,
          website: form.website,
          treatmentId: treatmentId || undefined,
          // PA01/FI01: campaña y canal de origen del enlace (?c=…&utm_source=…).
          origin: bookingOrigin(),
        }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "No se pudo completar la reserva.");
      setConfirmation(json.booking);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo completar la reserva.");
    } finally {
      setSubmitting(false);
    }
  };

  const joinGroup = async () => {
    if (!groupSel) return;
    setFormError(null);
    if (form.firstName.trim().length < 2 || form.lastName.trim().length < 2) {
      setFormError("Ingresa tu nombre y apellido.");
      return;
    }
    if (!isValidRun(form.run)) {
      setFormError("El RUN no es válido. Revisa el número y el dígito verificador.");
      return;
    }
    if (!form.consent) {
      setFormError("Debes aceptar el uso de tus datos para reservar.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${api}/grupos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: groupSel.id,
          firstName: form.firstName,
          lastName: form.lastName,
          run: form.run,
          phone: form.phone,
          email: form.email,
          consent: form.consent,
          communications: form.communications,
          website: form.website,
        }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "No se pudo completar la reserva.");
      setConfirmation({ when: json.booking.when, doctorName: `${json.booking.title} · ${json.booking.doctorName}`, clinicName: json.booking.clinicName });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo completar la reserva.");
    } finally {
      setSubmitting(false);
    }
  };

  const openWaitlist = () => {
    const today = chileToday();
    setWl({ from: today, to: plusDays(today, 14), pref: "any" });
    setFormError(null);
    setWaitlistOpen(true);
  };

  const joinWaitlist = async () => {
    setFormError(null);
    if (form.firstName.trim().length < 2 || form.lastName.trim().length < 2) {
      setFormError("Ingresa tu nombre y apellido.");
      return;
    }
    if (!isValidRun(form.run)) {
      setFormError("El RUN no es válido. Revisa el número y el dígito verificador.");
      return;
    }
    if (!form.consent) {
      setFormError("Debes aceptar el uso de tus datos para avisarte.");
      return;
    }
    if (!wl.from || !wl.to || wl.to < wl.from) {
      setFormError("Revisa las fechas: la final no puede ser anterior a la inicial.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${api}/waitlist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId: manualDoctor,
          fromDate: wl.from,
          toDate: wl.to,
          timePreference: wl.pref,
          firstName: form.firstName,
          lastName: form.lastName,
          run: form.run,
          phone: form.phone,
          email: form.email,
          consent: form.consent,
          communications: form.communications,
          website: form.website,
        }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "No se pudo completar la solicitud.");
      setWaitlisted(json.waitlist);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo completar la solicitud.");
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    "h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[15px] text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent";

  if (loadError) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md items-center px-4">
        <p className="w-full rounded-2xl border border-line bg-surface p-6 text-center text-ink">
          {loadError}
        </p>
      </main>
    );
  }

  if (!clinic) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md items-center justify-center px-4">
        <p className="text-ink-2">Cargando...</p>
      </main>
    );
  }

  if (waitlisted) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 px-4 py-10">
        <div className="rounded-3xl border border-success/30 bg-surface p-7 text-center shadow-sm">
          <BellRing className="mx-auto h-10 w-10 text-success" />
          <h1 className="mt-3 text-xl font-semibold text-ink">Te anotamos en la lista de espera</h1>
          <p className="mt-2 text-[15px] text-ink">
            {waitlisted.doctorName ? `${waitlisted.doctorName} · ` : ""}
            {waitlisted.clinicName}
          </p>
          <p className="mt-4 rounded-xl bg-surface-2 p-3 text-[13px] text-ink-2">
            Si se libera una hora que te acomode, te enviaremos un mensaje por WhatsApp o correo para que la tomes. La oferta dura poco
            tiempo y se envía a pocas personas a la vez: responde apenas la veas.
          </p>
        </div>
      </main>
    );
  }

  if (confirmation) {
    return (
      <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 px-4 py-10">
        <div className="rounded-3xl border border-success/30 bg-surface p-7 text-center shadow-sm">
          <CalendarCheck className="mx-auto h-10 w-10 text-success" />
          <h1 className="mt-3 text-xl font-semibold text-ink">Recibimos tu reserva</h1>
          <p className="mt-2 text-[15px] capitalize text-ink">{confirmation.when}</p>
          <p className="text-[15px] text-ink">
            {confirmation.doctorName} · {confirmation.clinicName}
          </p>
          {confirmation.deposit ? (
            <div className="mt-4 rounded-xl border border-accent/40 bg-surface-2 p-4 text-left">
              <p className="text-[14px] font-semibold text-ink">Paga el abono de {clp(confirmation.deposit.amount)} para asegurar tu hora</p>
              <p className="mt-1 text-[13px] text-ink-2">
                Tienes {confirmation.deposit.holdMinutes} minutos. Si no se paga a tiempo, la hora se libera. El pago va directo a la clínica.
              </p>
              <a href={confirmation.deposit.checkoutUrl} className="mt-3 inline-flex rounded-full bg-[#50C9D5] px-5 py-2.5 text-[14px] font-semibold text-slate-900">
                Pagar abono
              </a>
            </div>
          ) : null}
          <p className="mt-4 rounded-xl bg-surface-2 p-3 text-[13px] text-ink-2">
            Recepción confirmará tu hora. Si necesitas cambiarla, llama a la clínica
            {clinic.phone ? ` al ${clinic.phone}` : ""}.
          </p>
        </div>
      </main>
    );
  }

  // 2.6: una casilla obligatoria (términos y consentimiento informado, con enlace) y publicidad aparte, desmarcada.
  const patientFields = (emailHint = "para enviarte la confirmación") => (
    <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label htmlFor="bk-first" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              Nombre
              <input id="bk-first" autoComplete="given-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className={inputClass} />
            </label>
            <label htmlFor="bk-last" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              Apellido
              <input id="bk-last" autoComplete="family-name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className={inputClass} />
            </label>
            <label htmlFor="bk-run" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              RUN
              <input id="bk-run" inputMode="text" placeholder="12.345.678-5" value={form.run} onChange={(e) => setForm({ ...form, run: e.target.value })} className={inputClass} />
            </label>
            <label htmlFor="bk-phone" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              Telefono
              <input id="bk-phone" type="tel" autoComplete="tel" placeholder="+56 9 1234 5678" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass} />
            </label>
            <label htmlFor="bk-email" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2 sm:col-span-2">
              Correo (opcional, {emailHint})
              <input id="bk-email" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} />
            </label>
          </div>

          {/* Campo trampa para bots: invisible para personas. */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label htmlFor="bk-website">No completar</label>
            <input id="bk-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
          </div>

          <label htmlFor="bk-consent" className="mt-4 flex cursor-pointer items-start gap-2.5 text-[13px] text-ink-2">
            <input
              id="bk-consent"
              type="checkbox"
              checked={form.consent}
              onChange={(e) => setForm({ ...form, consent: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-[rgb(var(--rd-accent-strong))]"
            />
            <span>
              {MANDATORY_CONSENT_LABEL}{" "}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  setConsentOpen(true);
                }}
                className="font-medium text-accent-strong underline underline-offset-2"
              >
                (leer)
              </button>
              .
            </span>
          </label>
          <label htmlFor="bk-communications" className="mt-3 flex cursor-pointer items-start gap-2.5 text-[13px] text-ink-2">
            <input
              id="bk-communications"
              type="checkbox"
              checked={form.communications}
              onChange={(e) => setForm({ ...form, communications: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-[rgb(var(--rd-accent-strong))]"
            />
            <span>{marketingConsentLabel(clinic.name)} <span className="text-ink-3">Puedes cambiarlo cuando quieras.</span></span>
          </label>
    </>
  );

  const shownSlots = slots;

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-4 px-4 py-8">
      <header className="rounded-3xl bg-accent p-6 text-on-accent">
        <h1 className="text-2xl font-semibold tracking-tight">Reserva tu hora</h1>
        <p className="mt-1 text-[15px] text-white/90">{clinic.name}</p>
        <div className="mt-3 flex flex-col gap-1 text-[13px] text-white/90">
          {clinic.address ? (
            <span className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5" /> {clinic.address}
            </span>
          ) : null}
          {clinic.phone ? (
            <span className="flex items-center gap-1.5">
              <Phone className="h-3.5 w-3.5" /> {clinic.phone}
            </span>
          ) : null}
          <span className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" /> {clinic.openingTime} a {clinic.closingTime}, lunes a sabado
          </span>
        </div>
      </header>

      {groupSel ? (
        <section className="rounded-3xl border border-line bg-surface p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Confirma tus datos</h2>
              <p className="mt-1 text-[14px] text-ink">
                <span className="font-semibold">{groupSel.title}</span> · {groupSel.doctorName}
              </p>
              <p className="text-[14px] text-ink-2">{groupWhen(groupSel)}</p>
            </div>
            <button type="button" onClick={() => setGroupSel(null)} className="text-[13px] font-medium text-accent-strong underline underline-offset-2">
              Elegir otra
            </button>
          </div>

          {patientFields()}

          {formError ? <p className="mt-3 rounded-xl bg-danger-soft px-4 py-2.5 text-[13px] text-danger">{formError}</p> : null}

          <button
            type="button"
            onClick={() => void joinGroup()}
            disabled={submitting}
            className="mt-4 h-12 w-full rounded-xl bg-accent text-[15px] font-semibold text-on-accent transition hover:bg-accent-strong disabled:bg-accent"
          >
            {submitting ? "Reservando..." : "Tomar el cupo"}
          </button>
          <p className="mt-2 text-center text-[12px] text-ink-2">Recepción confirmará tu cupo. No se cobra nada al reservar.</p>
        </section>
      ) : waitlistOpen && !selected ? (
        <section className="rounded-3xl border border-line bg-surface p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                <BellRing className="h-4 w-4 text-accent-strong" /> Avísame si se libera una hora
              </h2>
              <p className="mt-1 text-[13px] text-ink-2">
                {manualDoctor ? doctorName.get(manualDoctor) ?? "Profesional" : "Con cualquier profesional"}. Te escribiremos si alguien cancela en las fechas que elijas.
              </p>
            </div>
            <button type="button" onClick={() => setWaitlistOpen(false)} className="text-[13px] font-medium text-accent-strong underline underline-offset-2">
              Volver a las horas
            </button>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label htmlFor="wl-from" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              Desde
              <input id="wl-from" type="date" min={chileToday()} max={plusDays(chileToday(), 60)} value={wl.from} onChange={(e) => setWl({ ...wl, from: e.target.value })} className={inputClass} />
            </label>
            <label htmlFor="wl-to" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              Hasta
              <input id="wl-to" type="date" min={wl.from || chileToday()} max={wl.from ? plusDays(wl.from, 30) : undefined} value={wl.to} onChange={(e) => setWl({ ...wl, to: e.target.value })} className={inputClass} />
            </label>
            <label htmlFor="wl-pref" className="flex flex-col gap-1 text-[12px] font-medium text-ink-2">
              Horario
              <select id="wl-pref" value={wl.pref} onChange={(e) => setWl({ ...wl, pref: e.target.value as typeof wl.pref })} className={inputClass}>
                <option value="any">Cualquier hora</option>
                <option value="morning">En la mañana</option>
                <option value="afternoon">En la tarde</option>
              </select>
            </label>
          </div>

          {patientFields("para avisarte también por correo")}

          {formError ? <p className="mt-3 rounded-xl bg-danger-soft px-4 py-2.5 text-[13px] text-danger">{formError}</p> : null}

          <button
            type="button"
            onClick={() => void joinWaitlist()}
            disabled={submitting}
            className="mt-4 h-12 w-full rounded-xl bg-accent text-[15px] font-semibold text-on-accent transition hover:bg-accent-strong disabled:bg-accent"
          >
            {submitting ? "Enviando..." : "Anotarme en la lista de espera"}
          </button>
          <p className="mt-2 text-center text-[12px] text-ink-2">No reserva una hora todavía: te avisamos si se libera una.</p>
        </section>
      ) : !selected ? (
        <>
          <section className="rounded-3xl border border-line bg-surface p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              <Sparkles className="h-4 w-4 text-accent-strong" />
              Cuéntanos qué necesitas
            </h2>
            <p className="mt-1 text-[13px] text-ink-2">
              Por ejemplo: &quot;una hora con ortodoncia el jueves en la tarde&quot;. No escribas datos personales aqui.
            </p>

            {messages.length > 0 ? (
              <div className="mt-3 flex flex-col gap-2" aria-live="polite">
                {messages.map((item, index) => (
                  <p
                    key={`${item.role}-${index}`}
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-[14px] ${
                      item.role === "user"
                        ? "self-end bg-accent text-on-accent"
                        : "self-start border border-line bg-surface-2 text-ink"
                    }`}
                  >
                    {item.text}
                  </p>
                ))}
              </div>
            ) : null}

            <div className="mt-3 flex gap-2">
              <input
                id="booking-chat"
                value={input}
                maxLength={300}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void ask();
                }}
                placeholder="Escribe aquí..."
                className={inputClass}
                aria-label="Que necesitas"
              />
              <button
                type="button"
                onClick={() => void ask()}
                disabled={asking || !input.trim()}
                className="inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-accent px-4 text-[14px] font-semibold text-on-accent transition hover:bg-accent-strong disabled:bg-accent"
              >
                <Send className="h-4 w-4" />
                {asking ? "Buscando..." : "Buscar"}
              </button>
            </div>
          </section>

          <section className="rounded-3xl border border-line bg-surface p-5 shadow-sm">
            <h2 className="text-[15px] font-semibold text-ink">O elige tu mismo</h2>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <label htmlFor="booking-doctor" className="flex min-w-[200px] flex-1 flex-col gap-1 text-[12px] font-medium text-ink-2">
                Profesional
                <Select
                  id="booking-doctor"
                  ariaLabel="Profesional"
                  value={manualDoctor}
                  onChange={setManualDoctor}
                  options={[{ value: "", label: "Cualquier profesional" }, ...doctors.map((doctor) => ({ value: doctor.id, label: `${doctor.name} · ${doctor.specialty}` }))]}
                />
              </label>
              <button
                type="button"
                onClick={() => void loadManualSlots(manualDoctor)}
                disabled={slotsLoading}
                className="h-11 rounded-xl border border-accent px-4 text-[14px] font-semibold text-accent-strong transition hover:bg-accent-mist disabled:opacity-60"
              >
                {slotsLoading ? "Cargando..." : "Ver horas"}
              </button>
            </div>
          </section>

          {groups.length > 0 ? (
            <section className="rounded-3xl border border-line bg-surface p-5 shadow-sm" aria-label="Sesiones grupales">
              <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                <Users className="h-4 w-4 text-accent-strong" /> Sesiones grupales
              </h2>
              <p className="mt-1 text-[13px] text-ink-2">Talleres, clases o terapias en grupo con cupos libres.</p>
              <ul className="mt-3 flex flex-col gap-2">
                {groups.map((g) => (
                  <li key={g.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setGroupSel(g);
                        setFormError(null);
                      }}
                      className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left transition hover:border-accent hover:bg-accent-mist"
                    >
                      <span>
                        <span className="block text-[15px] font-semibold text-ink">{g.title}</span>
                        <span className="block text-[13px] text-ink-2">{groupWhen(g)}</span>
                        <span className="block text-[13px] text-ink-2">{g.doctorName}</span>
                      </span>
                      <span className="rounded-full bg-accent-mist px-2.5 py-1 text-[12px] font-semibold text-accent-strong">
                        {g.seatsLeft === 1 ? "Queda 1 cupo" : `Quedan ${g.seatsLeft} cupos`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {message ? <p className="rounded-xl bg-warning-soft px-4 py-3 text-[13px] text-warning">{message}</p> : null}

          {shownSlots.length > 0 ? (
            <section className="rounded-3xl border border-line bg-surface p-5 shadow-sm">
              <h2 className="text-[15px] font-semibold text-ink">Horas disponibles</h2>
              <div className="mt-3 flex flex-col gap-4">
                {groupByDay(shownSlots).map(([date, daySlots]) => (
                  <div key={date}>
                    <p className="text-[13px] font-medium capitalize text-ink-2">{formatDay(date)}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {daySlots.map((slot) => (
                        <button
                          key={`${slot.doctorId}-${slot.startAt}`}
                          type="button"
                          onClick={() => {
                            setSelected(slot);
                            setFormError(null);
                          }}
                          className="rounded-xl border border-line bg-surface px-3 py-2 text-left text-[13px] transition hover:border-accent hover:bg-accent-mist"
                        >
                          <span className="block text-[15px] font-semibold text-ink">{slot.time}</span>
                          <span className="block text-ink-2">
                            {slot.doctorId === "any" ? "Cualquier profesional" : slot.doctorName ?? doctorName.get(slot.doctorId) ?? "Profesional"}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {waitlistEnabled && searched && !slotsLoading ? (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-dashed border-accent/60 bg-accent-mist p-5">
              <p className="text-[14px] text-ink">
                <span className="font-semibold">¿Ninguna hora te acomoda?</span> Te avisamos si se libera una
                {manualDoctor ? ` con ${doctorName.get(manualDoctor) ?? "ese profesional"}` : ""}.
              </p>
              <button type="button" onClick={openWaitlist} className="inline-flex h-10 items-center gap-2 rounded-xl border border-accent bg-surface px-4 text-[14px] font-semibold text-accent-strong hover:bg-white">
                <BellRing className="h-4 w-4" /> Avísame si se libera
              </button>
            </section>
          ) : null}
        </>
      ) : (
        <section className="rounded-3xl border border-line bg-surface p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Confirma tus datos</h2>
              <p className="mt-1 text-[14px] capitalize text-ink">
                {formatDay(selected.date)}, {selected.time} ·{" "}
                {selected.doctorId === "any" ? <span className="normal-case">con el profesional que esté libre (te lo confirmamos al reservar)</span> : selected.doctorName ?? doctorName.get(selected.doctorId) ?? "Profesional"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="text-[13px] font-medium text-accent-strong underline underline-offset-2"
            >
              Cambiar hora
            </button>
          </div>

          {deposits ? (
            <label className="mt-4 flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink">¿A qué vienes? (opcional)</span>
              <select value={treatmentId} onChange={(e) => setTreatmentId(e.target.value)} className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] text-ink">
                <option value="">Consulta o no estoy seguro</option>
                {deposits.treatments.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} · abono {clp(t.deposit)}
                  </option>
                ))}
              </select>
              {treatmentId ? (
                <span className="text-[12.5px] text-ink-2">Al reservar pagarás el abono en línea. Tienes {deposits.holdMinutes} minutos para hacerlo.</span>
              ) : null}
            </label>
          ) : null}

          {patientFields()}

          {formError ? <p className="mt-3 rounded-xl bg-danger-soft px-4 py-2.5 text-[13px] text-danger">{formError}</p> : null}

          <button
            type="button"
            onClick={() => void submit()}
            disabled={submitting}
            className="mt-4 h-12 w-full rounded-xl bg-accent text-[15px] font-semibold text-on-accent transition hover:bg-accent-strong disabled:bg-accent"
          >
            {submitting ? "Reservando..." : "Confirmar reserva"}
          </button>
          <p className="mt-2 text-center text-[12px] text-ink-2">
            Recepción confirmará tu hora. No se cobra nada al reservar.
          </p>
        </section>
      )}
      <ImageViewerOverlay
        open={consentOpen}
        src={`/reservar/${encodeURIComponent(bookingKey)}/consentimiento`}
        title="Términos y consentimiento informado"
        mimeType="text/html"
        label="Documento"
        onClose={() => setConsentOpen(false)}
      />
    </main>
  );
}
