"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, Clock3, Mail, MessageCircle, Moon, Send, type LucideIcon } from "lucide-react";
import type { EmailTemplate } from "@/domain/clinic-settings/entities/EmailTemplate";
import { Button, Input, Select, cn } from "@/presentation/ui";
import { Switch } from "@/presentation/ui/Switch";
import { SettingCard, SettingPage, SettingWait, TimeSelect, ToggleCard, useSetting, type SaveState } from "../kit";
import MessageEditor from "./MessageEditor";
import { NOTICES, currentText, type Notice } from "./notices";

export type WaText = { key: string; label: string; body: string; example: string[]; buttons: string[]; status: string; rejectedReason: string | null };
type Messaging = { connected: boolean; number: string | null; hours: number; texts: WaText[]; quota: { label: string; allowed: boolean } | null };
type Saved = { items: EmailTemplate[]; surveyEnabled: boolean };

const WHEN = [
  { value: "24", label: "El día anterior" },
  { value: "48", label: "2 días antes" },
  { value: "72", label: "3 días antes" },
  { value: "12", label: "12 horas antes" },
  { value: "4", label: "4 horas antes" },
  { value: "2", label: "2 horas antes" },
];

/** Mensajes y avisos › Avisos automáticos: todo lo que sale solo, por correo o por WhatsApp, en una sola página. */
export default function NoticesSettings() {
  const router = useRouter();
  const slug = useSearchParams().get("mensaje");
  const open = NOTICES.find((n) => n.slug === slug);
  const mail = useSetting<Saved>("/api/clinic-settings/email-templates", (j) => ({ items: j.items as EmailTemplate[], surveyEnabled: j.surveyEnabled !== false }), { method: "PUT" });
  const wa = useSetting<Messaging>(
    "/api/messaging/settings",
    (j) => {
      const c = j.connection as { status: string; displayPhoneNumber: string | null } | null;
      return { connected: c?.status === "CONNECTED", number: c?.displayPhoneNumber ?? null, hours: Number(j.reminderHoursBefore), texts: j.templates as WaText[], quota: (j.channelStatus as { quota: Messaging["quota"] }).quota };
    },
    { method: "POST", reply: true },
  );
  const night = useSetting("/api/crm/settings", (j) => { const i = j.item as { quietStart: string | null; quietEnd: string | null }; return { quietStart: i.quietStart, quietEnd: i.quietEnd }; }, { method: "PUT" });

  const m = mail.value;
  const w = wa.value;
  const q = night.value;
  const states: SaveState[] = [mail.state, wa.state, night.state];
  const state: SaveState = states.includes("saving") ? "saving" : states.includes("saved") ? "saved" : "idle";
  const savedOf = (n: Notice) => m?.items.find((t) => t.eventType === n.type);
  const isOn = (n: Notice) => (savedOf(n)?.enabled ?? true) && (n.type !== "SATISFACTION_SURVEY" || Boolean(m?.surveyEnabled));

  async function store(n: Notice, patch: Partial<Pick<EmailTemplate, "subject" | "body" | "enabled">>) {
    if (!m) return false;
    const { subject, body } = currentText(n.type, savedOf(n));
    const next = { eventType: n.type, subject, body, enabled: isOn(n), ...patch };
    const items = [...m.items.filter((t) => t.eventType !== n.type), { id: savedOf(n)?.id ?? n.type, ...next }];
    return Boolean(await mail.save({ items, ...(n.type === "SATISFACTION_SURVEY" ? { surveyEnabled: next.enabled } : {}) }, next));
  }

  if (!m || !w || !q) {
    return (
      <SettingPage id="notices">
        <SettingWait error={mail.error ?? wa.error ?? night.error} onRetry={() => { void mail.load(); void wa.load(); void night.load(); }} shape="list" />
      </SettingPage>
    );
  }
  if (open) {
    return <MessageEditor key={open.type} notice={open} saved={savedOf(open)} whatsapp={w.texts.find((t) => t.key === open.whatsapp)} onBack={() => router.push("/configuracion/avisos")} onSave={(text) => store(open, text)} state={mail.state} />;
  }

  const row = (n: Notice) => (
    <NoticeRow key={n.type} notice={n} on={isOn(n)} onToggle={(enabled) => void store(n, { enabled })}>
      <Link href={`/configuracion/avisos?mensaje=${n.slug}`} className="inline-flex h-10 items-center rounded-full border border-slate-200 bg-white px-4 text-[14px] font-semibold text-ink transition hover:border-accent">
        Ver mensaje
      </Link>
      {n.type === "APPOINTMENT_REMINDER" ? (
        <Select ariaLabel="Cuándo sale el recordatorio" searchable={false} value={String(w.hours)} options={WHEN.some((o) => o.value === String(w.hours)) ? WHEN : [...WHEN, { value: String(w.hours), label: `${w.hours} horas antes` }]} onChange={(v) => void wa.save({ hours: Number(v) }, { action: "reminder", hours: Number(v) })} wrapperClassName="w-[180px]" />
      ) : null}
    </NoticeRow>
  );

  return (
    <SettingPage id="notices" state={state}>
      <Channel wa={w} busy={wa.state === "saving"} act={(action) => void wa.save({}, { action })} />

      <SettingCard title="Al paciente">
        <ul className="-my-4 divide-y divide-slate-200/80">{NOTICES.filter((n) => n.who === "patient").map(row)}</ul>
      </SettingCard>

      <SettingCard title="A tu equipo" hint="Siempre por correo.">
        <ul className="-my-4 divide-y divide-slate-200/80">{NOTICES.filter((n) => n.who === "team").map(row)}</ul>
      </SettingCard>

      <div id="noche" className="scroll-mt-24">
        <ToggleCard icon={Moon} title="No escribir de noche" hint="Los recordatorios, las encuestas y las horas que se liberan esperan hasta la mañana. La confirmación de una hora recién tomada sí sale al tiro." checked={Boolean(q.quietStart && q.quietEnd)} onChange={(on) => void night.save(on ? { quietStart: "21:00", quietEnd: "08:00" } : { quietStart: null, quietEnd: null })}>
          <div className="flex flex-wrap items-center gap-2.5 text-[15.5px] text-ink">
            No escribir desde las
            <TimeSelect label="Desde qué hora no se escribe" from="17:00" value={q.quietStart ?? "21:00"} onChange={(quietStart) => void night.save({ quietStart })} />
            hasta las
            <TimeSelect label="Hasta qué hora no se escribe" to="12:00" value={q.quietEnd ?? "08:00"} onChange={(quietEnd) => void night.save({ quietEnd })} />
          </div>
        </ToggleCard>
      </div>

      <TryIt whatsapp={w.connected} />
    </SettingPage>
  );
}

function NoticeRow({ notice, on, onToggle, children }: { notice: Notice; on: boolean; onToggle: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
      <div className="min-w-0">
        <p className={cn("text-[15.5px] font-semibold", on ? "text-ink" : "text-ink-2")}>{notice.title}</p>
        <p className="mt-0.5 text-[14px] leading-relaxed text-ink-2">{on ? notice.hint : (notice.offHint ?? "Apagado: no se le avisa.")}</p>
      </div>
      <Switch className="sm:order-last" checked={on} onChange={onToggle} label={notice.title} />
      {on ? <div className="col-span-full flex flex-wrap items-center gap-2 sm:col-span-1">{children}</div> : <span className="max-sm:hidden" />}
    </li>
  );
}

/** Por dónde salen hoy los avisos, en una frase, y lo único que falta hacer (si falta algo). */
function Channel({ wa, busy, act }: { wa: Messaging; busy: boolean; act: (action: "submitAll" | "sync") => void }) {
  const waiting = wa.texts.filter((t) => ["PENDING", "IN_APPEAL"].includes(t.status));
  const missing = wa.texts.filter((t) => !["APPROVED", "PENDING", "IN_APPEAL"].includes(t.status));
  const refused = missing.filter((t) => t.status === "REJECTED");
  const ready = wa.texts.find((t) => t.key === "recordatorio_cita")?.status === "APPROVED";

  if (!wa.connected)
    return (
      <Status icon={Mail} title="Hoy tus avisos salen por correo" text="Si conectas tu WhatsApp, el recordatorio y la encuesta salen por ahí, y el correo queda de respaldo." action={<Link href="/configuracion/conexiones" className="inline-flex h-11 items-center gap-2 rounded-full bg-accent px-5 text-[15px] font-semibold text-on-accent transition hover:brightness-95"><MessageCircle className="h-[18px] w-[18px]" aria-hidden /> Conectar WhatsApp</Link>} />
    );
  if (wa.quota && !wa.quota.allowed)
    return <Status tone="warning" icon={MessageCircle} title="Se acabaron los WhatsApp de este mes" text="Hasta que parta el próximo mes, los avisos salen por correo." action={<Link href="/configuracion/plan" className="inline-flex h-11 items-center rounded-full border border-slate-200 bg-white px-5 text-[15px] font-semibold text-ink">Ver mi plan</Link>} />;
  if (missing.length)
    return (
      <Status tone="warning" icon={MessageCircle} title={refused.length ? "WhatsApp no aceptó un mensaje" : "Falta un paso: WhatsApp tiene que aprobar tus mensajes"} text={refused.length ? `«${refused[0].label}» sale por correo mientras tanto. Puedes pedirlo de nuevo.` : "Se pide una sola vez. Mientras lo aprueban, los avisos salen por correo."} action={<Button loading={busy} onClick={() => act("submitAll")}>{refused.length ? "Pedir de nuevo" : "Pedir aprobación"}</Button>} />
    );
  if (!ready || waiting.length)
    return <Status icon={Clock3} title="WhatsApp está revisando tus mensajes" text="Puede tardar hasta un día. Mientras tanto salen por correo." action={<Button variant="secondary" loading={busy} onClick={() => act("sync")}>Revisar ahora</Button>} />;
  return <Status icon={CheckCircle2} title="Tus avisos salen por WhatsApp" text={`Desde ${wa.number ?? "tu número"}. A quien no tenga WhatsApp le llegan por correo.${wa.quota ? ` Este mes: ${wa.quota.label}.` : ""}`} />;
}

function Status({ icon: Icon, title, text, action, tone }: { icon: LucideIcon; title: string; text: string; action?: React.ReactNode; tone?: "warning" }) {
  return (
    <SettingCard tone={tone}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl", tone ? "bg-amber-100 text-amber-800" : "bg-accent-soft text-accent-strong")}><Icon className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden /></span>
        <div className="min-w-[220px] flex-1">
          <h2 className="font-display text-[17px] font-bold text-ink">{title}</h2>
          <p className="mt-0.5 text-[14.5px] leading-relaxed text-ink-2">{text}</p>
        </div>
        {action}
      </div>
    </SettingCard>
  );
}

/** Una prueba con datos inventados: el mismo campo sirve para correo o celular. */
function TryIt({ whatsapp }: { whatsapp: boolean }) {
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function send() {
    const value = to.trim();
    const channel = value.includes("@") ? "email" : "whatsapp";
    setBusy(true);
    setResult(null);
    const res = await fetch("/api/messaging/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(channel === "email" ? { channel, email: value } : { channel, phone: value }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string; result?: { status: string; reason?: string } } | null;
    setBusy(false);
    const sent = Boolean(j?.ok && j.result?.status === "SENT");
    setResult({ ok: sent, text: sent ? `Enviado. Revisa ${channel === "email" ? "tu correo" : "tu WhatsApp"}.` : (j?.result?.reason ?? j?.error ?? "No se pudo enviar. Revisa tu conexión.") });
  }

  return (
    <SettingCard icon={Send} title="Pruébalo contigo" hint="Te llega el recordatorio de una cita inventada.">
      <form className="flex flex-wrap items-center gap-2.5" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <div className="min-w-[220px] flex-1"><Input aria-label="Tu correo o tu celular" placeholder={whatsapp ? "Tu correo o tu celular" : "Tu correo"} value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <Button type="submit" variant="secondary" loading={busy} disabled={!to.trim()}>Enviar prueba</Button>
      </form>
      {result ? <p role="status" className={cn("-mt-2 text-[14.5px] font-medium", result.ok ? "text-success" : "text-danger")}>{result.text}</p> : null}
    </SettingCard>
  );
}
