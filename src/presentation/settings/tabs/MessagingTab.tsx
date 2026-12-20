"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Loader2, MessageCircle, RefreshCw, Send, ShieldCheck } from "lucide-react";

type Template = {
  key: string;
  name: string;
  label: string;
  body: string;
  variables: string[];
  transactional: boolean;
  status: string;
  rejectedReason: string | null;
  statusAt: string | null;
};
type Snapshot = {
  connection: {
    status: string;
    displayPhoneNumber: string | null;
    verifiedName: string | null;
    qualityRating: string | null;
    messagingLimitTier: string | null;
    qualityCheckedAt: string | null;
    lastError: string | null;
  } | null;
  quietHours: { start: string; end: string } | null;
  reminderHoursBefore: number;
  selfService: { cancelHours: number; rescheduleHours: number; otherProfessional: boolean };
  templates: Template[];
  stats: Array<{ channel: string; status: string; count: number }>;
  channelStatus?: { blockers: string[]; quota: { label: string; allowed: boolean } | null; fallbacks: Array<{ code: string; label: string; count: number }> };
};

const STATUS: Record<string, { label: string; tone: string }> = {
  NOT_SUBMITTED: { label: "Sin enviar a Meta", tone: "bg-slate-100 text-slate-600" },
  PENDING: { label: "En revisión", tone: "bg-amber-50 text-amber-700" },
  APPROVED: { label: "Aprobada", tone: "bg-emerald-50 text-emerald-700" },
  REJECTED: { label: "Rechazada", tone: "bg-rose-50 text-rose-700" },
  PAUSED: { label: "Pausada por Meta", tone: "bg-amber-50 text-amber-700" },
  DISABLED: { label: "Desactivada", tone: "bg-rose-50 text-rose-700" },
};
const QUALITY: Record<string, { label: string; tone: string }> = {
  GREEN: { label: "Alta", tone: "bg-emerald-50 text-emerald-700" },
  YELLOW: { label: "Media", tone: "bg-amber-50 text-amber-700" },
  RED: { label: "Baja", tone: "bg-rose-50 text-rose-700" },
};
const LIMIT: Record<string, string> = {
  TIER_50: "50 personas al día",
  TIER_250: "250 personas al día",
  TIER_1K: "1.000 personas al día",
  TIER_10K: "10.000 personas al día",
  TIER_100K: "100.000 personas al día",
  TIER_UNLIMITED: "Sin límite",
};
const REMINDER_OPTIONS: Array<{ hours: number; label: string }> = [
  { hours: 24, label: "El día anterior" },
  { hours: 48, label: "2 días antes" },
  { hours: 72, label: "3 días antes" },
  { hours: 12, label: "12 horas antes" },
  { hours: 4, label: "4 horas antes" },
  { hours: 2, label: "2 horas antes" },
];
const SELF_HOURS = [0, 1, 2, 4, 12, 24, 48];
const hoursText = (h: number) => (h === 0 ? "hasta la hora de la cita" : `hasta ${h} ${h === 1 ? "hora" : "horas"} antes`);
const pill = "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold";
const btn = "inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 transition hover:border-slate-300 disabled:opacity-50";
const btnPrimary = "inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50";

/** PS12 · WhatsApp de la sede: número, calidad, plantillas de utilidad y un envío de prueba. */
export default function MessagingTab() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [testChannel, setTestChannel] = useState<"whatsapp" | "email">("email");
  const [testTo, setTestTo] = useState("");
  const [testResult, setTestResult] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/messaging/settings", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.ok ? setData(j as Snapshot) : setError(j.error ?? "No se pudo cargar.")))
      .catch(() => setError("No se pudo cargar."));
  }, []);

  const act = async (body: Record<string, string | number | boolean>, label: string) => {
    setBusy(label);
    setError(null);
    try {
      const res = await fetch("/api/messaging/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "No se pudo actualizar.");
      setData(j as Snapshot);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo actualizar.");
    } finally {
      setBusy(null);
    }
  };

  const sendTest = async () => {
    setBusy("test");
    setTestResult(null);
    setError(null);
    try {
      const res = await fetch("/api/messaging/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(testChannel === "email" ? { channel: "email", email: testTo.trim() } : { channel: "whatsapp", phone: testTo.trim() }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "No se pudo enviar.");
      const r = j.result as { status: string; reason?: string };
      setTestResult(
        r.status === "SENT"
          ? "Listo: revisa tu " + (testChannel === "email" ? "correo." : "WhatsApp.")
          : r.status === "SKIPPED"
            ? `No se envió. ${r.reason ?? ""}`
            : `No se pudo enviar. ${r.reason ?? ""}`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar.");
    } finally {
      setBusy(null);
    }
  };

  if (!data) return <p className="text-sm text-slate-500">{error ?? "Cargando…"}</p>;
  const c = data.connection;
  const connected = c?.status === "CONNECTED";
  const sent30 = data.stats.filter((s) => ["SENT", "DELIVERED", "READ"].includes(s.status)).reduce((a, s) => a + s.count, 0);
  const notSent30 = data.stats.filter((s) => ["SKIPPED", "FAILED"].includes(s.status)).reduce((a, s) => a + s.count, 0);

  return (
    <div className="flex flex-col gap-4">
      <section className="zs-glass rounded-[24px] p-5" aria-labelledby="wa-title">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-mist text-accent-strong">
              <MessageCircle size={18} aria-hidden />
            </span>
            <div>
              <h2 id="wa-title" className="text-base font-semibold text-slate-900">WhatsApp de la sede</h2>
              {connected ? (
                <p className="mt-0.5 text-sm text-slate-600">
                  {c?.verifiedName ?? "Número conectado"} · {c?.displayPhoneNumber ?? "sin número visible"}
                </p>
              ) : (
                <p className="mt-0.5 text-sm text-slate-600">
                  Sin conectar. Se conecta en <a className="font-medium text-accent-strong underline" href="/configuracion?vista=comunicaciones&tab=crm">CRM › Canales</a> con el registro de Meta. Mientras tanto, los avisos salen por correo.
                </p>
              )}
            </div>
          </div>
          {connected ? (
            <button type="button" className={btn} disabled={busy !== null} onClick={() => void act({ action: "quality" }, "quality")}>
              {busy === "quality" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />} Revisar calidad
            </button>
          ) : null}
        </div>
        {connected ? (
          <dl className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-white/70 p-3">
              <dt className="text-xs text-slate-500">Calidad del número</dt>
              <dd className="mt-1">
                {c?.qualityRating && QUALITY[c.qualityRating] ? <span className={`${pill} ${QUALITY[c.qualityRating].tone}`}>{QUALITY[c.qualityRating].label}</span> : <span className="text-sm text-slate-500">Sin revisar</span>}
              </dd>
            </div>
            <div className="rounded-2xl bg-white/70 p-3">
              <dt className="text-xs text-slate-500">Límite de Meta</dt>
              <dd className="mt-1 text-sm font-medium text-slate-800">{c?.messagingLimitTier ? (LIMIT[c.messagingLimitTier] ?? c.messagingLimitTier) : "Sin revisar"}</dd>
            </div>
            <div className="rounded-2xl bg-white/70 p-3">
              <dt className="text-xs text-slate-500">Últimos 30 días</dt>
              <dd className="mt-1 text-sm font-medium text-slate-800">
                {sent30} enviados · {notSent30} sin enviar
              </dd>
            </div>
          </dl>
        ) : null}
        <p className="mt-4 flex items-start gap-2 text-xs text-slate-500">
          <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden />
          Los avisos de citas y documentos salen a quien aceptó el consentimiento, salvo que haya apagado ese canal. Sin consentimiento solo recibe correos necesarios para su atención. La publicidad solo a quien la aceptó aparte.
          {data.quietHours ? ` Entre las ${data.quietHours.start} y las ${data.quietHours.end} no se envía nada: queda en espera.` : ""}
        </p>
      </section>

      {data.channelStatus ? (
        <section className="zs-glass rounded-[24px] p-5" aria-labelledby="estado-canal">
          <h2 id="estado-canal" className="text-base font-semibold text-slate-900">Estado del canal</h2>
          <p className="mt-0.5 text-sm text-slate-600">Por qué un aviso salió por correo en vez de WhatsApp.</p>
          {data.channelStatus.blockers.length ? (
            <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Hoy los avisos salen por correo: <b>{data.channelStatus.blockers.join(", ")}</b>.
            </p>
          ) : (
            <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">WhatsApp está listo: los avisos salen por WhatsApp y, si no se puede, por correo.</p>
          )}
          {data.channelStatus.quota ? <p className="mt-2 text-sm text-slate-600">WhatsApp: {data.channelStatus.quota.label}.</p> : null}
          {data.channelStatus.fallbacks.length ? (
            <ul className="mt-3 space-y-1 text-sm text-slate-700">
              {data.channelStatus.fallbacks.map((f) => (
                <li key={f.code} className="flex justify-between gap-3 rounded-lg bg-white/70 px-3 py-1.5">
                  <span>Por correo: {f.label}</span>
                  <span className="tabular-nums font-medium">{f.count.toLocaleString("es-CL")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-slate-500">En los últimos 30 días ningún aviso tuvo que salir por correo en vez de WhatsApp.</p>
          )}
        </section>
      ) : null}

      <section className="zs-glass rounded-[24px] p-5" aria-labelledby="rem-title">
        <div className="flex gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-mist text-accent-strong">
            <Clock size={18} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="rem-title" className="text-base font-semibold text-slate-900">Recordatorio de cita</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              Un solo mensaje por paciente y día, con un enlace para confirmar, cancelar o pedir otra hora. La respuesta aparece en la agenda al momento.
            </p>
            <label className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-700">
              Se envía
              <select
                className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm"
                value={data.reminderHoursBefore}
                disabled={busy !== null}
                onChange={(e) => void act({ action: "reminder", hours: Number(e.target.value) }, "reminder")}
              >
                {REMINDER_OPTIONS.map((o) => (
                  <option key={o.hours} value={o.hours}>
                    {o.label}
                  </option>
                ))}
              </select>
              {busy === "reminder" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null}
            </label>
            <div className="mt-4 border-t border-slate-200/70 pt-3">
              <p className="text-sm font-medium text-slate-800">Lo que el paciente puede hacer desde el enlace</p>
              <p className="mt-0.5 text-xs text-slate-500">Confirmar, siempre hasta la hora de la cita. Pasado el plazo, el enlace le pide llamar a la clínica.</p>
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700">
                {(["cancelHours", "rescheduleHours"] as const).map((field) => (
                  <label key={field} className="flex items-center gap-2">
                    {field === "cancelHours" ? "Cancelar" : "Cambiar de hora"}
                    <select
                      className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm"
                      value={data.selfService[field]}
                      disabled={busy !== null}
                      onChange={(e) => void act({ action: "selfService", ...data.selfService, [field]: Number(e.target.value) }, "selfService")}
                    >
                      {SELF_HOURS.map((h) => (
                        <option key={h} value={h}>
                          {hoursText(h)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={data.selfService.otherProfessional}
                    disabled={busy !== null}
                    onChange={(e) => void act({ action: "selfService", ...data.selfService, otherProfessional: e.target.checked }, "selfService")}
                  />
                  Puede elegir otro profesional
                </label>
                {busy === "selfService" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="zs-glass rounded-[24px] p-5" aria-labelledby="tpl-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="tpl-title" className="text-base font-semibold text-slate-900">Plantillas de avisos</h2>
            <p className="mt-0.5 text-sm text-slate-600">WhatsApp exige que Meta apruebe cada texto. Sin aprobación, ese aviso sale por correo.</p>
          </div>
          {connected ? (
            <button type="button" className={btn} disabled={busy !== null} onClick={() => void act({ action: "sync" }, "sync")}>
              {busy === "sync" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />} Actualizar estados
            </button>
          ) : null}
        </div>
        <ul className="mt-4 flex flex-col gap-2">
          {data.templates.map((t) => {
            const st = STATUS[t.status] ?? { label: t.status, tone: "bg-slate-100 text-slate-600" };
            const canSubmit = connected && ["NOT_SUBMITTED", "REJECTED"].includes(t.status);
            return (
              <li key={t.key} className="rounded-2xl bg-white/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{t.label}</p>
                  <div className="flex items-center gap-2">
                    <span className={`${pill} ${st.tone}`}>{st.label}</span>
                    {canSubmit ? (
                      <button type="button" className={btn} disabled={busy !== null} onClick={() => void act({ action: "submit", key: t.key }, t.key)}>
                        {busy === t.key ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Send size={14} aria-hidden />} {t.status === "REJECTED" ? "Enviar de nuevo" : "Enviar a Meta"}
                      </button>
                    ) : null}
                  </div>
                </div>
                <p className="mt-1.5 text-sm text-slate-600">{t.body.replace(/\{\{(\d+)\}\}/g, (_m, n) => `[${t.variables[Number(n) - 1] ?? n}]`)}</p>
                {t.rejectedReason ? <p className="mt-1 text-xs text-rose-700">Motivo de Meta: {t.rejectedReason}</p> : null}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="zs-glass rounded-[24px] p-5" aria-labelledby="test-title">
        <h2 id="test-title" className="text-base font-semibold text-slate-900">Envío de prueba</h2>
        <p className="mt-0.5 text-sm text-slate-600">Manda el recordatorio con datos de ejemplo a tu propio número o correo.</p>
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void sendTest();
          }}
        >
          <div role="radiogroup" aria-label="Canal de la prueba" className="flex rounded-full border border-slate-200 bg-white p-0.5">
            {(["email", "whatsapp"] as const).map((ch) => (
              <button
                key={ch}
                type="button"
                role="radio"
                aria-checked={testChannel === ch}
                onClick={() => {
                  setTestChannel(ch);
                  setTestTo("");
                  setTestResult(null);
                }}
                className={`rounded-full px-3 py-1 text-sm font-medium ${testChannel === ch ? "bg-slate-900 text-white" : "text-slate-600"}`}
              >
                {ch === "email" ? "Correo" : "WhatsApp"}
              </button>
            ))}
          </div>
          <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs text-slate-500">
            {testChannel === "email" ? "Tu correo" : "Tu celular"}
            <input
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              type={testChannel === "email" ? "email" : "tel"}
              inputMode={testChannel === "email" ? "email" : "tel"}
              placeholder={testChannel === "email" ? "nombre@clinica.cl" : "+56 9 1234 5678"}
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              required
            />
          </label>
          <button type="submit" className={btnPrimary} disabled={busy !== null || !testTo.trim()}>
            {busy === "test" ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Send size={14} aria-hidden />} Enviar prueba
          </button>
        </form>
        {testResult ? (
          <p role="status" className="mt-3 flex items-center gap-2 text-sm text-slate-700">
            {testResult.startsWith("Listo") ? <CheckCircle2 size={16} className="text-emerald-600" aria-hidden /> : <Clock size={16} className="text-amber-600" aria-hidden />} {testResult}
          </p>
        ) : null}
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
