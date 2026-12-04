"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarCheck, CalendarClock, CalendarPlus, CalendarX2, Clock, MapPin, Phone, ShieldCheck, Wallet } from "lucide-react";
import RescheduleSlotPicker from "@/presentation/common/RescheduleSlotPicker";
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Skeleton, ThemeToggle, cn, formatCLP, useConfirm, useToast } from "@/presentation/ui";

type Appt = { id: string; startAt: string; endAt?: string; status: string; statusLabel: string; doctorName: string; canChange?: boolean; canCancel?: boolean; canReschedule?: boolean };
type Data = {
  patient: { firstName: string; email: string | null; phone: string | null; communicationsConsent: boolean | null };
  clinic: { name: string; phone: string | null; address: string | null; bookingUrl: string | null };
  upcoming: Appt[];
  past: Appt[];
  payments: { pendingCount: number; pendingAmount: number };
  rules?: { cancelHours: number; rescheduleHours: number };
};

const dayFmt = new Intl.DateTimeFormat("es-CL", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Santiago" });
const timeFmt = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Portal del paciente (sesión 9): se abre con el enlace personal que entrega la clínica.
 * Próximas citas (confirmar, cancelar o cambiar de hora dentro de los plazos de la sede, PA15), anteriores, pagos pendientes y
 * preferencias de comunicaciones. Sin datos clínicos (eso exige una identificación más fuerte).
 */
export default function Portal({ token }: { token: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<Data | null>(null);
  const [status, setStatus] = useState<"loading" | "error" | "invalid" | "ready">("loading");
  const [errorText, setErrorText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const api = `/api/enlace/${encodeURIComponent(token)}`;

  const load = useCallback(async () => {
    try {
      const res = await fetch(api, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (res.status === 404) {
        setErrorText(json?.error ?? "Este enlace no es válido.");
        setStatus("invalid");
        return;
      }
      if (!res.ok || !json?.ok) throw new Error();
      setData(json.data);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const change = async (a: Appt, action: "confirmar" | "cancelar") => {
    if (action === "cancelar") {
      const ok = await confirm({
        title: "¿Cancelar tu hora?",
        message: `${cap(dayFmt.format(new Date(a.startAt)))} a las ${timeFmt.format(new Date(a.startAt))} con ${a.doctorName}. La hora queda libre para otra persona.`,
        confirmLabel: "Sí, cancelar",
        cancelLabel: "No, mantener",
        tone: "danger",
      });
      if (!ok) return;
    }
    setBusy(a.id);
    try {
      const res = await fetch(`${api}/citas/${a.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo cambiar.");
      toast({ tone: "success", message: action === "confirmar" ? "¡Listo! Tu hora quedó confirmada." : "Tu hora quedó cancelada." });
      await load();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo cambiar." });
    } finally {
      setBusy(null);
    }
  };

  const reschedule = async (a: Appt, startAt: string, doctorId: string) => {
    const res = await fetch(`${api}/citas/${a.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reagendar", newStartAt: startAt, doctorId }) });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo cambiar la hora.");
    setMoving(null);
    toast({ tone: "success", message: `¡Listo! Tu hora quedó para el ${dayFmt.format(new Date(json.startAt))} a las ${timeFmt.format(new Date(json.startAt))}.` });
    await load();
  };

  const setConsent = async (value: boolean) => {
    setBusy("consent");
    try {
      const res = await fetch(`${api}/preferencias`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ communications: value }) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar.");
      setData((d) => (d ? { ...d, patient: { ...d.patient, communicationsConsent: value } } : d));
      toast({ tone: "success", message: value ? "Te avisaremos por correo o WhatsApp." : "No te enviaremos novedades ni recordatorios." });
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo guardar." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-10 border-b border-line bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center gap-3 px-4 py-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent font-display font-bold text-on-accent">{(data?.clinic.name || "Z").charAt(0)}</span>
          <p className="min-w-0 flex-1 truncate font-semibold text-ink">{data?.clinic.name || "Tu clínica"}</p>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-6">
        {status === "loading" ? (
          <>
            <Skeleton className="h-10 w-2/3 rounded-full" />
            <Skeleton className="h-40 rounded-2xl" />
            <Skeleton className="h-32 rounded-2xl" />
          </>
        ) : status === "invalid" ? (
          <Card>
            <EmptyState icon={ShieldCheck} title="Este enlace ya no sirve" description={`${errorText} Por seguridad, los enlaces vencen a los 30 días.`} />
          </Card>
        ) : status === "error" || !data ? (
          <Card><ErrorState title="No pudimos abrir tu portal" onRetry={() => void load()} /></Card>
        ) : (
          <>
            <div>
              <h1 className="font-display text-3xl font-bold text-ink">Hola, {data.patient.firstName}</h1>
              <p className="mt-1 text-sm text-ink-2">Aquí ves y manejas tus horas en {data.clinic.name}.</p>
            </div>

            {data.upcoming.length === 0 ? (
              <Card>
                <EmptyState
                  icon={CalendarPlus}
                  title="No tienes horas próximas"
                  action={data.clinic.bookingUrl ? <Button icon={CalendarPlus} onClick={() => window.location.assign(data.clinic.bookingUrl!)}>Reservar una hora</Button> : undefined}
                  description={data.clinic.bookingUrl ? undefined : "Llama a la clínica para agendar."}
                />
              </Card>
            ) : (
              data.upcoming.map((a, i) => (
                <Card key={a.id} className={cn("flex flex-col gap-3 animate-rise", i === 0 && "border-accent/50")}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      {i === 0 ? <p className="text-sm font-medium text-accent-strong">Tu próxima hora</p> : null}
                      <p className="font-display text-xl font-bold text-ink">{cap(dayFmt.format(new Date(a.startAt)))}</p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-ink-2"><Clock className="h-4 w-4" aria-hidden />{timeFmt.format(new Date(a.startAt))} · {a.doctorName}</p>
                    </div>
                    <Badge tone={a.status === "CONFIRMED" ? "success" : "warning"}>{a.statusLabel}</Badge>
                  </div>
                  {moving === a.id ? (
                    <RescheduleSlotPicker
                      slotsUrl={(from, doctorId) => `${api}/citas/${a.id}/horas${from || doctorId ? "?" : ""}${from ? `from=${from}` : ""}${from && doctorId ? "&" : ""}${doctorId ? `doctorId=${encodeURIComponent(doctorId)}` : ""}`}
                      onSubmit={(startAt, doctorId) => reschedule(a, startAt, doctorId)}
                      onClose={() => setMoving(null)}
                    />
                  ) : a.canChange ? (
                    <div className="flex flex-wrap gap-2">
                      {a.status === "SCHEDULED" ? (
                        <Button icon={CalendarCheck} loading={busy === a.id} onClick={() => void change(a, "confirmar")}>Confirmar que voy</Button>
                      ) : null}
                      {a.canReschedule ?? a.canChange ? (
                        <Button variant="secondary" icon={CalendarClock} disabled={busy === a.id} onClick={() => setMoving(a.id)}>Cambiar hora</Button>
                      ) : null}
                      {a.canCancel ?? a.canChange ? (
                        <Button variant="secondary" icon={CalendarX2} disabled={busy === a.id} onClick={() => void change(a, "cancelar")}>Cancelar</Button>
                      ) : null}
                      {a.canCancel === false ? <p className="w-full text-sm text-ink-3">Para cancelarla ahora, llama a la clínica.</p> : null}
                    </div>
                  ) : (
                    <p className="text-sm text-ink-3">Si necesitas cambiarla, llama a la clínica.</p>
                  )}
                </Card>
              ))
            )}

            {data.clinic.bookingUrl && data.upcoming.length ? (
              <Button variant="secondary" icon={CalendarPlus} onClick={() => window.location.assign(data.clinic.bookingUrl!)}>Reservar otra hora</Button>
            ) : null}

            {data.payments.pendingCount ? (
              <Card className="flex items-center gap-3">
                <Wallet className="h-5 w-5 shrink-0 text-warning" aria-hidden />
                <p className="text-sm text-ink">
                  Tienes <strong>{formatCLP(data.payments.pendingAmount)}</strong> por pagar ({data.payments.pendingCount}). Puedes pagarlo en tu próxima visita.
                </p>
              </Card>
            ) : null}

            {data.past.length ? (
              <Card padded={false} className="overflow-hidden">
                <div className="px-5 pt-5"><CardHeader title="Horas anteriores" /></div>
                <ul className="mt-3 divide-y divide-line border-t border-line">
                  {data.past.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                      <span>
                        <span className="block text-ink">{cap(dayFmt.format(new Date(a.startAt)))}</span>
                        <span className="block text-ink-3">{a.doctorName}</span>
                      </span>
                      <Badge tone={a.status === "COMPLETED" ? "success" : a.status === "CANCELLED" ? "neutral" : "warning"}>{a.statusLabel}</Badge>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}

            <Card>
              <CardHeader title="Avisos" description="Recordatorios de tus horas y novedades de la clínica." />
              <label className="mt-3 flex cursor-pointer items-start gap-3 text-sm text-ink">
                <input
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--zs-accent-strong))]"
                  checked={data.patient.communicationsConsent === true}
                  disabled={busy === "consent"}
                  onChange={(e) => void setConsent(e.target.checked)}
                />
                Quiero recibir recordatorios y novedades por correo o WhatsApp.
              </label>
            </Card>

            <footer className="flex flex-col gap-1 px-1 pb-6 text-sm text-ink-2">
              {data.clinic.phone ? <a href={`tel:${data.clinic.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 text-accent-strong hover:underline"><Phone className="h-4 w-4" aria-hidden />{data.clinic.phone}</a> : null}
              {data.clinic.address ? <p className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" aria-hidden />{data.clinic.address}</p> : null}
              <p className="mt-2 text-xs text-ink-3">Este enlace es personal: no lo compartas. Tu ficha clínica no se muestra aquí; pídela en la clínica (Ley 20.584).</p>
            </footer>
          </>
        )}
      </main>
    </div>
  );
}
