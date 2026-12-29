"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BellRing, CalendarCheck, Clock, MapPin, Phone, Users } from "lucide-react";
import { areasIn, type Area } from "@/lib/booking/areas";
import ImageViewerOverlay from "@/presentation/common/ImageViewerOverlay";
import AssistantChat from "./AssistantChat";
import PatientFields, { emptyPatient, missing } from "./PatientFields";
import SlotPicker from "./SlotPicker";
import {
  ANY,
  DAYS_AHEAD,
  WINDOW,
  bookingOrigin,
  cap,
  card,
  chileToday,
  clp,
  formatDay,
  groupWhen,
  inputClass,
  labelClass,
  linkClass,
  messageOf,
  pick,
  plusDays,
  primary,
  request,
  title,
  type ClinicInfo,
  type Confirmation,
  type Doctor,
  type GroupOffer,
  type Reason,
  type Slot,
} from "./shared";

type Info = { clinic: ClinicInfo; doctors: Doctor[]; waitlist: boolean; assistant: boolean; reasons: { holdMinutes: number; items: Reason[] } };
type Panel = { kind: "slot"; slot: Slot } | { kind: "group"; group: GroupOffer } | { kind: "waitlist" } | null;

/**
 * Reserva por internet: qué necesitas → con quién → qué hora → tus datos. Lo que tiene una sola respuesta no se
 * pregunta, y las horas cargan solas.
 */
export default function PublicBooking({ bookingKey }: { bookingKey: string }) {
  const api = `/api/public/booking/${encodeURIComponent(bookingKey)}`;
  const [info, setInfo] = useState<Info | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [groups, setGroups] = useState<GroupOffer[]>([]);

  const [areaKey, setAreaKey] = useState<string | null>(null);
  const [doctorId, setDoctorId] = useState(ANY);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [nextFrom, setNextFrom] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  /** Horas que encontró el asistente: mandan sobre las elegidas a mano. */
  const [found, setFound] = useState<Slot[] | null>(null);

  const [panel, setPanel] = useState<Panel>(null);
  const [form, setForm] = useState(emptyPatient);
  const [reasonId, setReasonId] = useState("");
  const [range, setRange] = useState({ from: "", to: "", pref: "any" as "any" | "morning" | "afternoon" });
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [waitlisted, setWaitlisted] = useState<{ doctorName: string | null; clinicName: string } | null>(null);

  useEffect(() => {
    let alive = true;
    request<Info>(`${api}/info`, null, "La reserva no está disponible.")
      .then((data) => alive && setInfo(data))
      .catch((error) => alive && setLoadError(messageOf(error, "La reserva no está disponible.")));
    // F-017: si falla, la página sigue funcionando con las horas sueltas.
    request<{ sessions: GroupOffer[] }>(`${api}/grupos`, null, "")
      .then((data) => alive && setGroups(data.sessions))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [api]);

  const areas = useMemo(() => areasIn(info?.doctors ?? []), [info]);
  const area = areas.length === 1 ? areas[0] : (areas.find((a) => a.key === areaKey) ?? null);
  const people = area?.people ?? [];
  // Con una sola persona no hay «cualquiera»: es ella.
  const doctor = people.length === 1 ? people[0] : (people.find((p) => p.id === doctorId) ?? null);
  const who = doctor?.id ?? ANY;
  const nameOf = useMemo(() => new Map((info?.doctors ?? []).map((d) => [d.id, d.name])), [info]);

  // Si se cambia de atención o de persona mientras carga, la respuesta anterior ya no cuenta.
  const turn = useRef(0);
  const nextStep = useRef<HTMLElement>(null);
  const bring = useRef(false);
  const load = useCallback(
    async (area: string, professional: string, start: string, before: Slot[]) => {
      const mine = ++turn.current;
      const last = plusDays(chileToday(), DAYS_AHEAD);
      let from: string | null = start;
      let list = before;
      setLoading(true);
      setSlotsError(null);
      try {
        // Si en esas dos semanas no hay nada, sigue con las siguientes sin que haya que pedirlo.
        while (from && list.length === before.length) {
          const query = new URLSearchParams({ area, doctorId: professional, from, days: String(WINDOW) });
          const data: { slots: Slot[] } = await request(`${api}/slots?${query}`, null, "No pudimos cargar las horas.");
          if (mine !== turn.current) return;
          list = [...list, ...data.slots];
          const next = plusDays(from, WINDOW);
          from = next > last ? null : next;
        }
        setNextFrom(from);
      } catch (error) {
        if (mine !== turn.current) return;
        setSlotsError(messageOf(error, "No pudimos cargar las horas."));
      }
      setSlots(list);
      setLoading(false);
    },
    [api],
  );

  const key = area?.key ?? null;
  useEffect(() => {
    setSlots(null);
    if (key) void load(key, who, chileToday(), []);
  }, [key, who, load]);

  // En celular lo que sigue queda bajo la lista: sin esto parece que al tocar no pasó nada. Se repite cuando llegan
  // las horas, porque antes la página es muy corta para bajar.
  const goNext = useCallback(() => {
    if (window.innerWidth >= 640) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    nextStep.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  }, []);
  useEffect(() => {
    if (!bring.current || loading || !slots) return;
    bring.current = false;
    goNext();
  }, [loading, slots, goNext]);

  const open = (next: Panel) => {
    setFormError(null);
    setPanel(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (loadError)
    return (
      <Notice>
        <b className="block font-display text-lg font-semibold text-ink">{loadError}</b>
        <span className="mt-1.5 block text-[15px] text-ink-2">Puede que el enlace esté cortado o que la clínica lo haya cambiado. Pídeles el nuevo o llámalos para reservar.</span>
      </Notice>
    );
  if (!info) return <Notice>Cargando…</Notice>;
  const { clinic } = info;

  if (waitlisted) {
    return (
      <Done icon={<BellRing className="mx-auto h-10 w-10 text-success" />} title="Te anotamos en la lista de espera">
        <p className="mt-2 text-[15px] text-ink">{[waitlisted.doctorName, waitlisted.clinicName].filter(Boolean).join(" · ")}</p>
        <p className="mt-4 rounded-xl bg-surface-2 p-3 text-[14px] text-ink-2">
          Si se libera una hora que te acomode, te enviaremos un mensaje por WhatsApp o correo para que la tomes. Respóndelo apenas lo veas: se envía a pocas personas a la vez y dura poco tiempo.
        </p>
      </Done>
    );
  }

  if (confirmation) {
    return (
      <Done icon={<CalendarCheck className="mx-auto h-10 w-10 text-success" />} title="Recibimos tu reserva">
        <p className="mt-2 text-[15px] text-ink">{cap(confirmation.when)}</p>
        <p className="text-[15px] text-ink">
          {confirmation.doctorName} · {confirmation.clinicName}
        </p>
        {confirmation.deposit ? (
          <div className="mt-4 rounded-xl border border-accent/40 bg-surface-2 p-4 text-left">
            <p className="text-[15px] font-semibold text-ink">Paga el abono de {clp(confirmation.deposit.amount)} para asegurar tu hora</p>
            <p className="mt-1 text-[14px] text-ink-2">Tienes {confirmation.deposit.holdMinutes} minutos. Si no se paga a tiempo, la hora se libera. El pago va directo a la clínica.</p>
            <a href={confirmation.deposit.checkoutUrl} className="mt-3 inline-flex rounded-full bg-accent px-5 py-2.5 text-[14px] font-semibold text-on-accent transition hover:bg-accent-strong">
              Pagar abono
            </a>
          </div>
        ) : null}
        <p className="mt-4 rounded-xl bg-surface-2 p-3 text-[14px] text-ink-2">
          Recepción confirmará tu hora. Si necesitas cambiarla, llama a la clínica{clinic.phone ? ` al ${clinic.phone}` : ""}.
        </p>
      </Done>
    );
  }

  // Los motivos de la atención elegida, más los que hace cualquiera.
  const slotArea: Area | null = panel?.kind === "slot" && panel.slot.doctorId !== ANY ? (info.doctors.find((d) => d.id === panel.slot.doctorId)?.area ?? area) : area;
  const reasons = info.reasons.items.filter((r) => !r.area || r.area === slotArea?.key);
  // F-011: a esta hora puede estar ocupada la sala o el equipo de un motivo.
  const full = new Set(panel?.kind === "slot" ? panel.slot.full : []);
  const reason = reasons.find((r) => r.id === reasonId && !full.has(r.id)) ?? null;
  const person = { firstName: form.firstName, lastName: form.lastName, run: form.run, phone: form.phone, email: form.email, consent: form.consent, communications: form.communications, website: form.website };

  const send = async () => {
    if (!panel || sending) return;
    const error = missing(form, panel.kind === "waitlist" ? "avisarte" : "reservar");
    if (error) return setFormError(error);
    if (panel.kind === "waitlist" && (!range.from || !range.to || range.to < range.from)) return setFormError("Revisa las fechas: la final no puede ser anterior a la inicial.");
    setFormError(null);
    setSending(true);
    try {
      if (panel.kind === "slot") {
        const { doctorId: professional, startAt } = panel.slot;
        // PA01/FI01: campaña y canal de origen del enlace (?c=…&utm_source=…).
        const data = await request<{ booking: Confirmation }>(`${api}/book`, { ...person, doctorId: professional, area: slotArea?.key, startAt, treatmentId: reason?.id, origin: bookingOrigin() }, "No pudimos completar la reserva.");
        setConfirmation(data.booking);
      } else if (panel.kind === "group") {
        const { booking } = await request<{ booking: { when: string; title: string; doctorName: string; clinicName: string } }>(`${api}/grupos`, { ...person, sessionId: panel.group.id }, "No pudimos completar la reserva.");
        setConfirmation({ when: booking.when, doctorName: `${booking.title} · ${booking.doctorName}`, clinicName: booking.clinicName });
      } else {
        const data = await request<{ waitlist: { doctorName: string | null; clinicName: string } }>(
          `${api}/waitlist`,
          { ...person, doctorId: doctor?.id ?? "", area: area?.key, fromDate: range.from, toDate: range.to, timePreference: range.pref },
          "No pudimos anotarte.",
        );
        setWaitlisted(data.waitlist);
      }
      window.scrollTo({ top: 0 });
    } catch (e) {
      setFormError(messageOf(e, "No pudimos completar la solicitud."));
    } finally {
      setSending(false);
    }
  };

  const askWho = people.length > 1 && !found;

  const withWhom = doctor ? doctor.name : area ? `cualquier profesional de ${area.name.toLowerCase()}` : "cualquier profesional";
  const shown = found ?? slots;

  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col gap-4 px-4 py-8">
      <header className="rounded-3xl bg-accent p-6 text-on-accent">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Reserva tu hora</h1>
        <p className="mt-1 text-[16px]">{clinic.name}</p>
        <div className="mt-3 flex flex-col gap-1 text-[14px]">
          {clinic.address ? (
            <span className="flex items-start gap-1.5">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0" /> {clinic.address}
            </span>
          ) : null}
          {clinic.phone ? (
            <a href={`tel:${clinic.phone.replace(/[^\d+]/g, "")}`} className="flex items-start gap-1.5 hover:underline">
              <Phone className="mt-0.5 h-4 w-4 shrink-0" /> {clinic.phone}
            </a>
          ) : null}
          <span className="flex items-start gap-1.5">
            <Clock className="mt-0.5 h-4 w-4 shrink-0" /> {cap(clinic.hours)}
          </span>
        </div>
      </header>

      {panel ? (
        <section className={card}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className={title}>{panel.kind === "waitlist" ? "Avísame si se libera una hora" : "Tus datos"}</h2>
              {panel.kind === "slot" ? (
                <p className="mt-1 text-[15px] text-ink">
                  {cap(formatDay(panel.slot.date))}, {panel.slot.time}, con {panel.slot.doctorId === ANY ? withWhom : (nameOf.get(panel.slot.doctorId) ?? withWhom)}
                </p>
              ) : panel.kind === "group" ? (
                <p className="mt-1 text-[15px] text-ink">
                  <span className="font-semibold">{panel.group.title}</span>, con {panel.group.doctorName}
                  <span className="block text-ink-2">{groupWhen(panel.group)}</span>
                </p>
              ) : (
                <p className="mt-1 text-[14px] text-ink-2">Con {withWhom}. Te escribiremos si alguien cancela en las fechas que elijas.</p>
              )}
            </div>
            <button type="button" onClick={() => open(null)} className={linkClass}>
              {panel.kind === "group" ? "Elegir otra" : panel.kind === "waitlist" ? "Volver a las horas" : "Cambiar hora"}
            </button>
          </div>

          {panel.kind === "waitlist" ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <label htmlFor="wl-from" className={labelClass}>
                Desde
                <input id="wl-from" type="date" min={chileToday()} max={plusDays(chileToday(), 60)} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} className={inputClass} />
              </label>
              <label htmlFor="wl-to" className={labelClass}>
                Hasta
                <input id="wl-to" type="date" min={range.from || chileToday()} max={range.from ? plusDays(range.from, 30) : undefined} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} className={inputClass} />
              </label>
              <label htmlFor="wl-pref" className={labelClass}>
                Horario
                <select id="wl-pref" value={range.pref} onChange={(e) => setRange({ ...range, pref: e.target.value as typeof range.pref })} className={inputClass}>
                  <option value="any">Cualquier hora</option>
                  <option value="morning">En la mañana</option>
                  <option value="afternoon">En la tarde</option>
                </select>
              </label>
            </div>
          ) : null}

          {panel.kind === "slot" && reasons.length ? (
            <label htmlFor="bk-reason" className={`${labelClass} mt-4`}>
              ¿A qué vienes? (opcional)
              <select id="bk-reason" value={reason?.id ?? ""} onChange={(e) => setReasonId(e.target.value)} className={inputClass}>
                <option value="">Consulta o no estoy seguro</option>
                {reasons.map((r) => (
                  <option key={r.id} value={r.id} disabled={full.has(r.id)}>
                    {r.name}
                    {full.has(r.id) ? " · no disponible a esta hora" : r.deposit ? ` · abono ${clp(r.deposit)}` : ""}
                  </option>
                ))}
              </select>
              {reasons.some((r) => full.has(r.id)) ? <span className="font-normal">Si vienes a algo que dice «no disponible a esta hora», elige otra hora.</span> : null}
              {reason?.deposit ? <span className="font-normal">Al reservar pagarás el abono en línea. Tienes {info.reasons.holdMinutes} minutos para hacerlo.</span> : null}
            </label>
          ) : null}

          <PatientFields form={form} onChange={setForm} clinicName={clinic.name} emailHint={panel.kind === "waitlist" ? "para avisarte también por correo" : undefined} onReadConsent={() => setConsentOpen(true)} />

          {formError ? (
            <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-4 py-2.5 text-[14px] text-danger">
              {formError}
            </p>
          ) : null}
          <button type="button" onClick={() => void send()} disabled={sending} className={`${primary} mt-4`}>
            {sending ? "Enviando…" : panel.kind === "waitlist" ? "Anotarme en la lista de espera" : panel.kind === "group" ? "Tomar el cupo" : "Reservar"}
          </button>
          <p className="mt-2 text-center text-[13px] text-ink-2">
            {panel.kind === "waitlist" ? "Esto no reserva una hora: te avisamos si se libera una." : reason?.deposit && panel.kind === "slot" ? "Recepción confirmará tu hora." : "Recepción confirmará tu hora. No se cobra nada al reservar."}
          </p>
        </section>
      ) : (
        <>
          {info.assistant ? <AssistantChat api={api} onSlots={setFound} /> : null}

          {!info.doctors.length ? (
            <section className={card}>
              <p className="text-[15px] text-ink">Por ahora no hay horas para reservar por internet.{clinic.phone ? ` Llama a la clínica al ${clinic.phone}.` : ""}</p>
            </section>
          ) : null}

          {areas.length > 1 ? (
            <section className={card} aria-label="Qué necesitas">
              <h2 className={title}>¿Qué necesitas?</h2>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {areas.map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    aria-pressed={area?.key === a.key}
                    onClick={() => {
                      setAreaKey(a.key);
                      setDoctorId(ANY);
                      setFound(null);
                      bring.current = area?.key !== a.key;
                      requestAnimationFrame(goNext);
                    }}
                    className={pick(area?.key === a.key)}
                  >
                    <span className="block text-[15px] font-semibold text-ink">{a.name}</span>
                    <span className="block text-[13px] text-ink-2">{a.people.length === 1 ? a.people[0].name : `${a.people.length} profesionales`}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {area && askWho ? (
            <section ref={nextStep} className={`${card} scroll-mt-4`} aria-label="Con quién">
              <h2 className={title}>¿Con quién?</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {[{ id: ANY, name: "Cualquiera" }, ...people].map((p) => (
                  <button key={p.id} type="button" aria-pressed={who === p.id} onClick={() => setDoctorId(p.id)} className={`${pick(who === p.id)} !rounded-full !py-2 text-[15px] font-medium text-ink`}>
                    {p.name}
                  </button>
                ))}
              </div>
              {who === ANY ? <p className="mt-2 text-[14px] text-ink-2">Ves todas las horas libres. Te confirmamos con quién al reservar.</p> : null}
            </section>
          ) : null}

          {area || found ? (
            <section ref={askWho ? undefined : nextStep} className={`${card} scroll-mt-4`} aria-label="Hora" aria-busy={loading}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className={title}>{found ? "Horas que encontramos" : "¿Qué día y a qué hora?"}</h2>
                {found ? (
                  <button type="button" onClick={() => setFound(null)} className={linkClass}>
                    Buscar por mi cuenta
                  </button>
                ) : null}
              </div>
              <div className="mt-3">
                {shown?.length ? <SlotPicker slots={shown} onPick={(slot) => open({ kind: "slot", slot })} nameOf={found ? (s) => s.doctorName ?? nameOf.get(s.doctorId) ?? null : undefined} /> : null}
                {!found && loading ? <p className="text-[15px] text-ink-2">Buscando horas libres…</p> : null}
                {!found && !loading && slots && !slots.length && !slotsError ? <p className="text-[15px] text-ink">No quedan horas libres en los próximos {DAYS_AHEAD} días con {withWhom}.</p> : null}
                {!found && slotsError ? (
                  <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-[14px] text-danger">
                    {slotsError}{" "}
                    <button type="button" onClick={() => area && void load(area.key, who, chileToday(), [])} className="font-semibold underline underline-offset-2">
                      Reintentar
                    </button>
                  </p>
                ) : null}
                {!found && !loading && slots?.length && nextFrom && area ? (
                  <button type="button" onClick={() => void load(area.key, who, nextFrom, slots)} className={`${linkClass} mt-4`}>
                    Ver fechas más adelante
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}

          {info.waitlist && area && slots && !loading ? (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-dashed border-accent/60 bg-accent-mist p-5">
              <p className="text-[15px] text-ink">
                <span className="font-semibold">¿Ninguna hora te acomoda?</span> Te avisamos si se libera una con {withWhom}.
              </p>
              <button
                type="button"
                onClick={() => {
                  setRange({ from: chileToday(), to: plusDays(chileToday(), WINDOW), pref: "any" });
                  open({ kind: "waitlist" });
                }}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-accent bg-surface px-5 text-[14px] font-semibold text-accent-deep transition hover:bg-accent-soft"
              >
                <BellRing className="h-4 w-4" /> Avísame
              </button>
            </section>
          ) : null}

          {groups.length ? (
            <section className={card} aria-label="Sesiones grupales">
              <h2 className={`${title} flex items-center gap-2`}>
                <Users className="h-4 w-4 text-accent-strong" /> Sesiones grupales
              </h2>
              <p className="mt-1 text-[14px] text-ink-2">Talleres, clases o terapias en grupo con cupos libres.</p>
              <ul className="mt-3 flex flex-col gap-2">
                {groups.map((g) => (
                  <li key={g.id}>
                    <button type="button" onClick={() => open({ kind: "group", group: g })} className={`${pick(false)} flex w-full flex-wrap items-center justify-between gap-2`}>
                      <span>
                        <span className="block text-[15px] font-semibold text-ink">{g.title}</span>
                        <span className="block text-[14px] text-ink-2">{groupWhen(g)}</span>
                        <span className="block text-[14px] text-ink-2">{g.doctorName}</span>
                      </span>
                      <span className="rounded-full bg-accent-mist px-2.5 py-1 text-[13px] font-semibold text-accent-deep">{g.seatsLeft === 1 ? "Queda 1 cupo" : `Quedan ${g.seatsLeft} cupos`}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      <ImageViewerOverlay open={consentOpen} src={`/reservar/${encodeURIComponent(bookingKey)}/consentimiento`} title="Términos y consentimiento informado" mimeType="text/html" label="Documento" onClose={() => setConsentOpen(false)} />
    </main>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md items-center px-4">
      <p className="w-full rounded-2xl border border-line bg-surface p-6 text-center text-ink">{children}</p>
    </main>
  );
}

function Done({ icon, title: heading, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 px-4 py-10">
      <div className="rounded-3xl border border-success/30 bg-surface p-7 text-center shadow-sm">
        {icon}
        <h1 className="mt-3 font-display text-xl font-semibold text-ink">{heading}</h1>
        {children}
      </div>
    </main>
  );
}
