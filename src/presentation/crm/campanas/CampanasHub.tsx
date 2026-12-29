"use client";

/**
 * Campañas del CRM (D-178), ordenadas como un módulo de marketing por correo, con el diseño de Zensya:
 * - Resumen: entrega, aperturas, clics, fallidos y bajas con su meta, salud de envío, embudo y comparación.
 * - Correos: difusiones por correo (borrador, programada, enviando, enviada) que se editan a pantalla completa.
 * - Publicaciones: las campañas de eventos y promociones de siempre (D-154, D-167).
 * - Redes sociales: calendario de lo que se publica en Instagram, Facebook y otras (F-047).
 * - Plantillas: diseños guardados para empezar rápido.
 * - Bajas: quienes no reciben (dijeron que no a las comunicaciones).
 */
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Ban, Copy, Loader2, Mail, MoreHorizontal, Plus, Search, Trash2, Workflow, X, XCircle } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { cn } from "@/presentation/ui/cn";
import { Odometer } from "@/presentation/ui/Odometer";
import { SidePanel } from "@/presentation/ui/SidePanel";
import { btnClass } from "@/presentation/ui/zs";
import { renderEmail, type EmailDesign } from "@/lib/crm/emailDesign";
import { sampleVars } from "@/lib/crm/emailVariables";
import { EMAIL_LIBRARY } from "@/lib/crm/emailLibrary";
import { graphFromSteps, type FlowInput } from "@/lib/crm/flows";
import type { CampaignDto } from "@/server/campaigns/CampaignsService";
import type { EmailCampaignDto } from "@/server/crm/EmailCampaignsService";
import type { MassStatus } from "@/presentation/events/types";
import { CrmHeader, EmptyState, Section, Segmented, Switch } from "../ui";
import Campanas from "./Campanas";
import Funnel from "./Funnel";
import Plan from "./Plan";
import Redes from "./Redes";

type Tab = "resumen" | "todas" | "correos" | "publicaciones" | "redes" | "plantillas" | "bajas";
type Template = { id: string; name: string; subject: string; design: EmailDesign; updatedAt: string };
type Ctx = { clinicName: string; logoUrl: string | null; reviewUrl: string | null; /** Página de reservas, si está encendida. */ bookingUrl: string | null };

const STATUS: Record<EmailCampaignDto["status"], [string, string]> = {
  draft: ["Sin terminar", "bg-slate-100 text-slate-600"],
  scheduled: ["Programado", "bg-accent-mist text-accent-strong"],
  sending: ["Enviando", "bg-amber-50 text-amber-700"],
  sent: ["Enviado", "bg-success-soft text-success"],
  cancelled: ["Cancelado", "bg-slate-100 text-slate-500"],
};
const pct = (n: number, d: number) => (d ? (n / d) * 100 : 0);
const fmtPct = (v: number) => `${v >= 10 || v === 0 ? Math.round(v) : v.toFixed(1)}%`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-CL", { day: "numeric", month: "short" }) : "—");

export default function CampanasHub(props: {
  emails: EmailCampaignDto[];
  templates: Template[];
  campaigns: CampaignDto[];
  massStatus: MassStatus | null;
  ctx: Ctx;
  canManage: boolean;
  /** Secuencias: flujos de Automatizaciones con pasos de correo (D-180). */
  sequences: Array<{ id: string; name: string; status: string; emails: number; enrolled: number }>;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const initial = (params.get("tab") as Tab) || "resumen";
  const [tab, setTab] = useState<Tab>(["resumen", "todas", "correos", "publicaciones", "redes", "plantillas", "bajas"].includes(initial) ? initial : "resumen");
  const [picker, setPicker] = useState(false);
  const toast = useToast();
  const [creating, setCreating] = useState<string | null>(null);

  const change = (t: Tab) => {
    setTab(t);
    router.replace(`/crm/campanas?tab=${t}`, { scroll: false });
  };

  async function create(templateId: string | null, libraryKey: string | null = null) {
    setCreating(libraryKey ? `lib:${libraryKey}` : templateId ?? "blank");
    try {
      const res = await fetch("/api/crm/email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ templateId, libraryKey }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; item?: { id: string } } | null;
      if (!res.ok || !j?.ok || !j.item) throw new Error(j?.error || "No se pudo crear la campaña.");
      router.push(`/crm/campanas/correo/${j.item.id}`);
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo crear la campaña." });
      setCreating(null);
    }
  }

  const sent = props.emails.filter((e) => e.status === "sent" || e.status === "sending");
  const t = sent.reduce((a, e) => ({ delivered: a.delivered + e.stats.delivered, opened: a.opened + e.stats.opened, clicked: a.clicked + e.stats.clicked }), { delivered: 0, opened: 0, clicked: 0 });

  return (
    <div className="flex flex-col gap-4">
      <CrmHeader
        title="Campañas"
        line={
          <>
            <b className="font-semibold text-slate-800">
              <Odometer value={t.delivered} />
            </b>{" "}
            correos llegaron · <b className="font-semibold text-slate-800">{fmtPct(pct(t.opened, t.delivered))}</b> los abrió ·{" "}
            <b className="font-semibold text-slate-800">{fmtPct(pct(t.clicked, t.delivered))}</b> hizo clic · <b className="font-semibold text-slate-800">{props.campaigns.length}</b> {props.campaigns.length === 1 ? "publicación" : "publicaciones"}
          </>
        }
        actions={
          props.canManage && tab !== "publicaciones" && tab !== "todas" && tab !== "redes" ? (
            <button type="button" className={btnClass("primary", "sm", "!h-9")} onClick={() => setPicker(true)}>
              <Plus className="h-4 w-4" strokeWidth={2.2} /> Nuevo correo
            </button>
          ) : null
        }
      />

      <Segmented
        label="Secciones de Campañas"
        value={tab}
        onChange={change}
        items={[
          { id: "resumen", label: "Resumen" },
          { id: "todas", label: "Todas" },
          { id: "correos", label: "Correos", count: props.emails.length },
          { id: "publicaciones", label: "Publicaciones", count: props.campaigns.length },
          { id: "redes", label: "Redes sociales" },
          { id: "plantillas", label: "Plantillas", count: props.templates.length },
          { id: "bajas", label: "No quieren correos" },
        ]}
      />

      <div key={tab} className="zs-in">
        {tab === "resumen" ? <Resumen emails={props.emails} /> : null}
        {tab === "todas" ? <Plan canManage={props.canManage} clinicName={props.ctx.clinicName} /> : null}
        {tab === "correos" ? <Correos emails={props.emails} sequences={props.sequences} canManage={props.canManage} onNew={() => setPicker(true)} /> : null}
        {tab === "publicaciones" ? <Campanas campaigns={props.campaigns} massStatus={props.massStatus} clinicName={props.ctx.clinicName} canManage={props.canManage} headless /> : null}
        {tab === "redes" ? <Redes canManage={props.canManage} bookingUrl={props.ctx.bookingUrl} /> : null}
        {tab === "plantillas" ? <Plantillas templates={props.templates} ctx={props.ctx} canManage={props.canManage} creating={creating} onUse={(id) => void create(id)} onUseLibrary={(k) => void create(null, k)} /> : null}
        {tab === "bajas" ? <Bajas /> : null}
      </div>

      {picker ? <TemplatePicker templates={props.templates} ctx={props.ctx} creating={creating} onPick={(id) => void create(id)} onPickLibrary={(k) => void create(null, k)} onClose={() => setPicker(false)} /> : null}
    </div>
  );
}

// ─── Resumen ─────────────────────────────────────────────────────────────────
type Totals = { recipients: number; delivered: number; failed: number; opened: number; clicked: number; unsub: number; bounced: number; complained: number };
function totalsOf(list: EmailCampaignDto[]): Totals {
  return list.reduce(
    (a, e) => ({
      recipients: a.recipients + e.stats.recipients,
      delivered: a.delivered + e.stats.delivered,
      failed: a.failed + e.stats.failed,
      opened: a.opened + e.stats.opened,
      clicked: a.clicked + e.stats.clicked,
      unsub: a.unsub + e.stats.unsubscribed,
      bounced: a.bounced + (e.stats.bounced ?? 0),
      complained: a.complained + (e.stats.complained ?? 0),
    }),
    { recipients: 0, delivered: 0, failed: 0, opened: 0, clicked: 0, unsub: 0, bounced: 0, complained: 0 },
  );
}
const ratesOf = (s: Totals) => ({
  delivery: pct(s.delivered, s.recipients),
  open: pct(s.opened, s.delivered),
  click: pct(s.clicked, s.delivered),
  failed: pct(s.failed, s.recipients),
  bounce: pct(s.bounced, s.delivered),
  complaint: pct(s.complained, s.delivered),
  unsub: pct(s.unsub, s.delivered),
});

function Resumen({ emails }: { emails: EmailCampaignDto[] }) {
  const [range, setRange] = useState<"30" | "90" | "all">("30");
  const [compare, setCompare] = useState(false);
  const days = range === "all" ? 0 : Number(range);
  const since = days ? Date.now() - days * 86_400_000 : 0;
  const sentAt = (e: EmailCampaignDto) => new Date(e.sentAt ?? e.updatedAt).getTime();
  const sentList = emails.filter((e) => e.status === "sent" || e.status === "sending");
  const list = sentList.filter((e) => sentAt(e) >= since);
  // Período anterior del mismo largo, para comparar (D-180).
  const prevList = days ? sentList.filter((e) => sentAt(e) >= since - days * 86_400_000 && sentAt(e) < since) : [];
  const s = totalsOf(list);
  const rates = ratesOf(s);
  const prev = ratesOf(totalsOf(prevList));
  const delta = (now: number, before: number, lowerIsBetter = false) => {
    if (!compare || !days || !prevList.length) return null;
    const d = now - before;
    if (Math.abs(d) < 0.05) return { text: "= igual", tone: "text-slate-400" };
    const good = lowerIsBetter ? d < 0 : d > 0;
    return { text: `${d > 0 ? "▲" : "▼"} ${Math.abs(d) >= 10 ? Math.round(Math.abs(d)) : Math.abs(d).toFixed(1)} puntos`, tone: good ? "text-success" : "text-red-600" };
  };
  const kpis: Array<{ label: string; value: string; target: string; ok: boolean | null; dot: string; delta?: { text: string; tone: string } | null }> = [
    { label: "Llegaron", value: String(s.delivered), target: `de ${s.recipients} enviados`, ok: null, dot: "bg-slate-400" },
    { label: "Llegan bien", value: fmtPct(rates.delivery), target: "Meta 98% o más", ok: s.recipients ? rates.delivery >= 98 : null, dot: "bg-accent", delta: delta(rates.delivery, prev.delivery) },
    { label: "Los abrieron", value: fmtPct(rates.open), target: "Meta 40% o más", ok: s.delivered ? rates.open >= 40 : null, dot: "bg-sky-400", delta: delta(rates.open, prev.open) },
    { label: "Hicieron clic", value: fmtPct(rates.click), target: "Meta 5% o más", ok: s.delivered ? rates.click >= 5 : null, dot: "bg-emerald-400", delta: delta(rates.click, prev.click) },
    { label: "No llegaron", value: fmtPct(rates.bounce), target: "Meta menos de 2%", ok: s.delivered ? rates.bounce < 2 : null, dot: "bg-amber-400", delta: delta(rates.bounce, prev.bounce, true) },
    { label: "Los marcaron no deseados", value: fmtPct(rates.complaint), target: "Meta menos de 0,1%", ok: s.delivered ? rates.complaint < 0.1 : null, dot: "bg-violet-400", delta: delta(rates.complaint, prev.complaint, true) },
    { label: "Pidieron no recibir más", value: fmtPct(rates.unsub), target: "Meta menos de 0,5%", ok: s.delivered ? rates.unsub < 0.5 : null, dot: "bg-rose-400", delta: delta(rates.unsub, prev.unsub, true) },
  ];
  const score = s.recipients
    ? (rates.bounce + rates.failed < 2 ? 40 : 0) + (rates.complaint < 0.1 ? 30 : 0) + (rates.delivery >= 98 ? 30 : Math.round((rates.delivery / 98) * 20))
    : 0;
  const health = !s.recipients ? "Sin envíos" : score >= 80 ? "Buena" : score >= 50 ? "Regular" : "Por mejorar";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Período" value={range} onChange={setRange} items={[{ id: "30", label: "30 días" }, { id: "90", label: "90 días" }, { id: "all", label: "Todo" }]} />
        {days ? (
          <label className="flex items-center gap-2 text-[13px] text-slate-600">
            <Switch checked={compare} onChange={setCompare} label="Comparar con el período anterior" /> Comparar con los {days} días anteriores
          </label>
        ) : null}
      </div>
      {!s.recipients ? (
        // Sin envíos, siete ceros no dicen nada: se explica qué va a aparecer.
        <div className="rounded-[18px] border border-dashed border-slate-300/70 px-6 py-14 text-center">
          <p className="font-display text-[17px] font-bold text-slate-900">{sentList.length ? "No mandaste correos en estos días" : "Todavía no mandas ningún correo"}</p>
          <p className="mx-auto mt-1 max-w-[460px] text-sm text-slate-500">Cuando mandes uno, aquí verás a cuántas personas les llegó, cuántas lo abrieron y cuántas tocaron un enlace.</p>
        </div>
      ) : (
      <>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-slate-200/70 bg-slate-200/70 md:grid-cols-4 xl:grid-cols-7">
        {kpis.map((k, i) => (
          <div key={k.label} className="zs-row-in bg-white px-4 py-3.5 last:col-span-2 xl:last:col-span-1" style={{ "--k": i } as CSSProperties}>
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className={cn("h-2 w-2 rounded-full", k.dot)} /> {k.label}
            </p>
            <p className="mt-1 font-display text-[24px] font-bold leading-none text-slate-900">{k.value}</p>
            <p className={cn("mt-1 text-xs", k.ok === null ? "text-slate-400" : k.ok ? "text-success" : "text-amber-700")}>{k.target}</p>
            {k.delta ? <p className={cn("zs-in mt-0.5 text-xs font-semibold tabular-nums", k.delta.tone)}>{k.delta.text}</p> : null}
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <section className="rounded-[18px] border border-slate-200/70 bg-white p-5">
          <p className="text-sm font-semibold text-slate-800">¿Están llegando bien?</p>
          <div className="mt-3 flex items-center gap-5">
            <Gauge value={score} label={health} />
            <ul className="flex flex-1 flex-col gap-2 text-[13px]">
              {[
                ["Pocas direcciones malas", s.recipients ? rates.bounce + rates.failed < 2 : null],
                ["Casi nadie lo marca como no deseado", s.delivered ? rates.complaint < 0.1 : null],
                ["Casi todos llegan", s.recipients ? rates.delivery >= 98 : null],
              ].map(([label, ok]) => (
                <li key={label as string} className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">{label}</span>
                  <span className={cn("font-semibold tabular-nums", ok === null ? "text-slate-400" : ok ? "text-success" : "text-amber-700")}>{ok === null ? "—" : ok ? "Bien" : "Por mejorar"}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <section className="rounded-[18px] border border-slate-200/70 bg-white p-5">
          <p className="mb-3 text-sm font-semibold text-slate-800">Qué hicieron con el correo</p>
          <Funnel
            detailed
            steps={[
              { key: "rec", label: "Enviados", value: s.recipients },
              { key: "del", label: "Llegaron", value: s.delivered },
              { key: "open", label: "Los abrieron", value: s.opened },
              { key: "click", label: "Hicieron clic", value: s.clicked },
            ]}
          />
        </section>
      </div>
      <Section title="Tus correos, comparados">
        {list.length ? (
          <div className="overflow-x-auto rounded-[18px] border border-slate-200/70 bg-white">
            <table className="w-full text-left text-sm max-sm:[&_td]:px-3 max-sm:[&_th]:px-3 max-sm:[&_:is(td,th):nth-child(3)]:hidden max-sm:[&_:is(td,th):nth-child(6)]:hidden max-sm:[&_:is(td,th):nth-child(7)]:hidden">
              <thead className="border-b border-slate-100 text-[13px] text-slate-500">
                <tr>
                  {["Correo", "Enviados", "Llegaron", "Los abrieron", "Hicieron clic", "No quieren más", "Fecha"].map((h) => (
                    <th key={h} className="px-4 py-2.5 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {list.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{e.name}</td>
                    <td className="px-4 py-2.5">{e.stats.recipients}</td>
                    <td className="px-4 py-2.5">{fmtPct(pct(e.stats.delivered, e.stats.recipients))}</td>
                    <td className="px-4 py-2.5">{fmtPct(pct(e.stats.opened, e.stats.delivered))}</td>
                    <td className="px-4 py-2.5">{fmtPct(pct(e.stats.clicked, e.stats.delivered))}</td>
                    <td className="px-4 py-2.5">{e.stats.unsubscribed}</td>
                    <td className="px-4 py-2.5 text-slate-500">{day(e.sentAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-[18px] border border-dashed border-slate-300/70 px-6 py-10 text-center text-sm text-slate-500">No hay correos enviados en este período.</p>
        )}
      </Section>
      </>
      )}
    </div>
  );
}

function Gauge({ value, label }: { value: number; label: string }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid h-[120px] w-[120px] shrink-0 place-items-center">
      <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgb(241 245 249)" strokeWidth="12" />
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgb(var(--rd-accent))" strokeWidth="12" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} style={{ transition: "stroke-dashoffset 900ms cubic-bezier(.16,1,.3,1)" }} />
      </svg>
      <div className="text-center">
        <p className="font-display text-[26px] font-bold leading-none text-slate-900">
          <Odometer value={value} />
        </p>
        <p className="mt-0.5 text-xs font-semibold text-slate-500">{label}</p>
      </div>
    </div>
  );
}

// ─── Correos ─────────────────────────────────────────────────────────────────
type EFilter = "all" | "draft" | "scheduled" | "sent";
const SEQUENCE: FlowInput = {
  name: "Secuencia de bienvenida",
  allowReentry: false,
  trigger: { type: "tag_added", tag: "Secuencia bienvenida" },
  graph: graphFromSteps([
    { type: "email", subject: "{{nombre}}, te damos la bienvenida", body: "", design: "lib:bienvenida" },
    { type: "wait", amount: 2, unit: "days" },
    { type: "email", subject: "{{nombre}}, ¿cómo sigues?", body: "", design: "lib:seguimiento" },
    { type: "wait", amount: 5, unit: "days" },
    { type: "email", subject: "{{nombre}}, ¿nos cuentas cómo te fue?", body: "", design: "lib:resena" },
  ]),
};

function Sequences({ sequences, canManage }: { sequences: Array<{ id: string; name: string; status: string; emails: number; enrolled: number }>; canManage: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    const res = await fetch("/api/crm/flows", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(SEQUENCE) });
    const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; item?: { id: string } } | null;
    if (!res.ok || !j?.ok || !j.item) {
      setBusy(false);
      return toast({ tone: "error", message: j?.error || "No se pudo crear." });
    }
    router.push(`/crm/automatizaciones/${j.item.id}`);
  }
  return (
    <Section
      title="Varios correos seguidos"
      aside={
        canManage ? (
          <button type="button" className={btnClass("quiet", "sm", "!h-8")} disabled={busy} onClick={() => void create()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Crear
          </button>
        ) : null
      }
    >
      {sequences.length ? (
        <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {sequences.map((q) => (
            <li key={q.id}>
              <button type="button" onClick={() => router.push(`/crm/automatizaciones/${q.id}`)} className="flex w-full items-center gap-3 rounded-[16px] border border-slate-200/70 bg-white px-3.5 py-3 text-left transition hover:-translate-y-px hover:border-slate-300 hover:shadow-[0_14px_28px_-20px_rgba(13,27,42,.45)]">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-accent-mist text-accent-strong">
                  <Workflow className="h-4 w-4" strokeWidth={1.9} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900">{q.name}</span>
                  <span className="text-xs text-slate-500">
                    {q.emails} {q.emails === 1 ? "correo" : "correos"} · {q.enrolled} {q.enrolled === 1 ? "persona" : "personas"}
                  </span>
                </span>
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", q.status === "active" ? "bg-success-soft text-success" : q.status === "paused" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-500")}>
                  {q.status === "active" ? "Funcionando" : q.status === "paused" ? "En pausa" : "Sin terminar"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-[16px] border border-dashed border-slate-300/70 px-5 py-5 text-sm text-slate-500">
          Sirve para enviar, por ejemplo, un correo hoy, otro en tres días y otro en una semana, sin acordarte tú. Se arma en Automatizaciones.
        </p>
      )}
    </Section>
  );
}

function Correos({ emails, sequences, canManage, onNew }: { emails: EmailCampaignDto[]; sequences: Array<{ id: string; name: string; status: string; emails: number; enrolled: number }>; canManage: boolean; onNew: () => void }) {
  const router = useRouter();
  const [filter, setFilter] = useState<EFilter>("all");
  const [q, setQ] = useState("");
  const counts = useMemo(
    () => ({ all: emails.length, draft: emails.filter((e) => e.status === "draft").length, scheduled: emails.filter((e) => e.status === "scheduled").length, sent: emails.filter((e) => e.status === "sent" || e.status === "sending").length }),
    [emails],
  );
  const shown = emails.filter((e) => (filter === "all" || e.status === filter || (filter === "sent" && e.status === "sending")) && (!q.trim() || `${e.name} ${e.subject}`.toLowerCase().includes(q.trim().toLowerCase())));
  if (!emails.length)
    return (
      <div className="flex flex-col gap-5">
      <Sequences sequences={sequences} canManage={canManage} />
      <EmptyState
        icon={<Mail className="h-5 w-5" strokeWidth={1.9} />}
        title="Todavía no hay correos"
        text="Elige un diseño, cambia los textos y las fotos, di a quiénes va y envíalo ahora o prográmalo. Solo le llega a quien aceptó recibir mensajes."
        action={
          canManage ? (
            <button type="button" className={btnClass("primary", "sm", "!h-9")} onClick={onNew}>
              <Plus className="h-4 w-4" /> Nuevo correo
            </button>
          ) : undefined
        }
      />
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      <Sequences sequences={sequences} canManage={canManage} />
      <p className="text-sm font-semibold text-slate-800">Tus correos</p>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <label className="flex h-9 w-full items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 transition focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/15 sm:w-[220px]">
          <Search className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.9} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar correo" aria-label="Buscar correo" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400" />
          {q ? (
            <button type="button" onClick={() => setQ("")} aria-label="Borrar búsqueda" className="grid h-5 w-5 place-items-center rounded-full text-slate-400 hover:bg-slate-100">
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </label>
        <Segmented
          label="Estado"
          value={filter}
          onChange={setFilter}
          items={[
            { id: "all", label: "Todos", count: counts.all },
            { id: "draft", label: "Sin terminar", count: counts.draft },
            { id: "scheduled", label: "Programados", count: counts.scheduled },
            { id: "sent", label: "Enviados", count: counts.sent },
          ]}
        />
      </div>
      <div className="overflow-visible rounded-[18px] border border-slate-200/70 bg-white">
        <div className="hidden grid-cols-[minmax(0,1.6fr)_110px_110px_90px_90px_110px_36px] gap-4 border-b border-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-800 lg:grid">
          <span>Correo</span>
          <span>Estado</span>
          <span>Enviados</span>
          <span>Lo abrieron</span>
          <span>Hizo clic</span>
          <span>Fecha</span>
          <span />
        </div>
        <ul className="divide-y divide-slate-100">
          {shown.map((e, i) => {
            const [label, tone] = STATUS[e.status];
            return (
              <li key={e.id} className="zs-row-in" style={{ "--k": i } as CSSProperties}>
                <div className="group relative grid items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-slate-50/80 max-lg:grid-cols-[minmax(0,1fr)_auto_36px] lg:grid-cols-[minmax(0,1.6fr)_110px_110px_90px_90px_110px_36px]">
                  <button type="button" className="absolute inset-0" aria-label={`Abrir ${e.name}`} onClick={() => router.push(`/crm/campanas/correo/${e.id}`)} />
                  <span className="pointer-events-none flex min-w-0 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-accent-mist text-accent-strong">
                      <Mail className="h-4 w-4" strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900">{e.name}</span>
                      <span className="block truncate text-xs text-slate-500">{e.subject || "Sin asunto"}</span>
                    </span>
                  </span>
                  <span className="pointer-events-none">
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", tone)}>{label}</span>
                  </span>
                  {/* En pantallas angostas las cifras van en una frase, no como números sueltos. */}
                  <span className="pointer-events-none pl-12 text-[13px] text-slate-600 max-lg:order-last max-lg:col-span-full lg:hidden">
                    {[e.stats.recipients ? `${e.stats.recipients} enviados` : null, e.stats.delivered ? `${fmtPct(pct(e.stats.opened, e.stats.delivered))} lo abrió` : null, e.status === "scheduled" ? `sale el ${day(e.scheduledAt)}` : e.sentAt ? day(e.sentAt) : `cambiado el ${day(e.updatedAt)}`].filter(Boolean).join(" · ")}
                  </span>
                  <span className="pointer-events-none text-sm tabular-nums text-slate-700 max-lg:hidden">{e.stats.recipients || "—"}</span>
                  <span className="pointer-events-none text-sm tabular-nums text-slate-700 max-lg:hidden">{e.stats.delivered ? fmtPct(pct(e.stats.opened, e.stats.delivered)) : "—"}</span>
                  <span className="pointer-events-none text-sm tabular-nums text-slate-700 max-lg:hidden">{e.stats.delivered ? fmtPct(pct(e.stats.clicked, e.stats.delivered)) : "—"}</span>
                  <span className="pointer-events-none text-xs text-slate-500 max-lg:hidden">{e.status === "scheduled" ? day(e.scheduledAt) : e.sentAt ? day(e.sentAt) : day(e.updatedAt)}</span>
                  {canManage ? <RowMenu email={e} /> : <span />}
                </div>
              </li>
            );
          })}
          {!shown.length ? <li className="px-4 py-8 text-center text-sm text-slate-500">Ningún correo en esta vista.</li> : null}
        </ul>
      </div>
    </div>
  );
}

function RowMenu({ email: e }: { email: EmailCampaignDto }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  async function act(path: string, method: "POST" | "DELETE", ok: string) {
    setOpen(false);
    const res = await fetch(path, { method });
    const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; item?: { id?: string } } | null;
    if (!res.ok || !j?.ok) return toast({ tone: "error", message: j?.error || "No se pudo completar." });
    toast({ tone: "success", message: ok });
    if (j.item?.id) router.push(`/crm/campanas/correo/${j.item.id}`);
    else router.refresh();
  }
  return (
    <span className="relative z-[1]">
      <button type="button" aria-label="Más acciones" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-800">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open ? (
        <span className="zs-in absolute right-0 top-9 z-20 flex w-44 flex-col rounded-xl border border-slate-200 bg-white p-1 shadow-lg" onMouseLeave={() => setOpen(false)}>
          <button type="button" onClick={() => void act(`/api/crm/email/${e.id}/duplicate`, "POST", "Copia creada.")} className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50">
            <Copy className="h-4 w-4" /> Duplicar
          </button>
          {e.status === "scheduled" || e.status === "sending" ? (
            <button type="button" onClick={() => void act(`/api/crm/email/${e.id}/cancel`, "POST", e.status === "scheduled" ? "Volvió a borrador." : "Envío detenido.")} className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50">
              <XCircle className="h-4 w-4" /> {e.status === "scheduled" ? "Cancelar programación" : "Detener envío"}
            </button>
          ) : null}
          {e.status !== "sending" ? (
            <button
              type="button"
              onClick={async () => {
                setOpen(false);
                if (await confirm({ title: `¿Eliminar «${e.name}»?`, message: "Se borra la campaña y sus cifras.", confirmLabel: "Eliminar", tone: "danger" })) void act(`/api/crm/email/${e.id}`, "DELETE", "Campaña eliminada.");
              }}
              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-red-600 hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4" /> Eliminar
            </button>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

// ─── Plantillas ──────────────────────────────────────────────────────────────
function Thumb({ design, ctx }: { design: EmailDesign; ctx: Ctx }) {
  const html = useMemo(() => renderEmail(design, { ...ctx, name: "María José Pérez", vars: sampleVars(ctx.clinicName) }), [design, ctx]);
  return (
    <div className="relative h-[220px] overflow-hidden rounded-[14px] border border-slate-200/70" style={{ background: design.styles.pageBg }}>
      <iframe title="Miniatura" sandbox="" srcDoc={html} tabIndex={-1} className="pointer-events-none absolute left-0 top-0 h-[880px] w-[800px] origin-top-left scale-[0.42] border-0" />
    </div>
  );
}

function Library({ ctx, canManage, creating, onUse }: { ctx: Ctx; canManage: boolean; creating: string | null; onUse: (key: string) => void }) {
  const [cat, setCat] = useState("Todas");
  const cats = ["Todas", ...Array.from(new Set(EMAIL_LIBRARY.map((l) => l.category)))];
  const items = EMAIL_LIBRARY.filter((l) => cat === "Todas" || l.category === cat);
  const designs = useMemo(() => Object.fromEntries(EMAIL_LIBRARY.map((l) => [l.key, l.design()])), []);
  return (
    <Section title="Biblioteca">
      <div className="mb-3">
        <Segmented label="Categoría" value={cat} onChange={setCat} items={cats.map((c) => ({ id: c, label: c }))} />
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {items.map((t, i) => (
          <li key={t.key} className="zs-row-in flex flex-col gap-2.5 rounded-[18px] border border-slate-200/70 bg-white p-3" style={{ "--k": i } as CSSProperties}>
            <Thumb design={designs[t.key]} ctx={ctx} />
            <div className="px-1">
              <span className="block truncate text-sm font-semibold text-slate-900">{t.name}</span>
              <span className="text-xs text-slate-500">{t.category}</span>
            </div>
            {canManage ? (
              <button type="button" className={btnClass("quiet", "sm", "!h-9")} disabled={Boolean(creating)} onClick={() => onUse(t.key)}>
                {creating === `lib:${t.key}` ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Usar diseño
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Plantillas({ templates, ctx, canManage, creating, onUse, onUseLibrary }: { templates: Template[]; ctx: Ctx; canManage: boolean; creating: string | null; onUse: (id: string) => void; onUseLibrary: (key: string) => void }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  return (
    <div className="flex flex-col gap-2">
    <Section title="Mis plantillas">
    {!templates.length ? (
      <p className="rounded-[16px] border border-dashed border-slate-300/70 px-5 py-5 text-sm text-slate-500">En el editor de un correo, usa «Plantilla» para guardar su diseño y reutilizarlo.</p>
    ) : (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {templates.map((t, i) => (
        <li key={t.id} className="zs-row-in flex flex-col gap-2.5 rounded-[18px] border border-slate-200/70 bg-white p-3" style={{ "--k": i } as CSSProperties}>
          <Thumb design={t.design} ctx={ctx} />
          <div className="flex items-start justify-between gap-2 px-1">
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-slate-900">{t.name}</span>
              <span className="block truncate text-xs text-slate-500">{t.subject || "Sin asunto"}</span>
            </span>
            {canManage ? (
              <button
                type="button"
                aria-label={`Eliminar ${t.name}`}
                onClick={async () => {
                  if (!(await confirm({ title: `¿Eliminar «${t.name}»?`, confirmLabel: "Eliminar", tone: "danger" }))) return;
                  const res = await fetch(`/api/crm/email/templates/${t.id}`, { method: "DELETE" });
                  if (!res.ok) return toast({ tone: "error", message: "No se pudo eliminar." });
                  toast({ tone: "success", message: "Plantilla eliminada." });
                  router.refresh();
                }}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            ) : null}
          </div>
          {canManage ? (
            <button type="button" className={btnClass("quiet", "sm", "!h-9")} disabled={Boolean(creating)} onClick={() => onUse(t.id)}>
              {creating === t.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Usar plantilla
            </button>
          ) : null}
        </li>
      ))}
    </ul>
    )}
    </Section>
    <Library ctx={ctx} canManage={canManage} creating={creating} onUse={onUseLibrary} />
    </div>
  );
}

function TemplatePicker({ templates, ctx, creating, onPick, onPickLibrary, onClose }: { templates: Template[]; ctx: Ctx; creating: string | null; onPick: (id: string | null) => void; onPickLibrary: (key: string) => void; onClose: () => void }) {
  const designs = useMemo(() => Object.fromEntries(EMAIL_LIBRARY.map((l) => [l.key, l.design()])), []);
  return (
    <SidePanel open onClose={onClose} width={760} title="Nuevo correo" description="Elige cómo empezar. Después cambias los textos y las fotos.">
        <ul className="grid gap-3 sm:grid-cols-2">
          <li>
            <button type="button" disabled={Boolean(creating)} onClick={() => onPick(null)} className="flex h-full min-h-[270px] w-full flex-col items-center justify-center gap-2 rounded-[18px] border-2 border-dashed border-slate-300 text-slate-500 transition hover:border-accent hover:bg-accent-mist/30 hover:text-accent-strong">
              {creating === "blank" ? <Loader2 className="h-6 w-6 animate-spin" /> : <Plus className="h-6 w-6" />}
              <span className="text-[15px] font-semibold">Empezar en blanco</span>
            </button>
          </li>
          {templates.map((t) => (
            <li key={t.id}>
              <button type="button" disabled={Boolean(creating)} onClick={() => onPick(t.id)} className="flex w-full flex-col gap-2 rounded-[18px] border border-slate-200 p-2.5 text-left transition hover:-translate-y-px hover:border-accent/60 hover:shadow-md">
                <Thumb design={t.design} ctx={ctx} />
                <span className="flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
                  {creating === t.id ? <Loader2 className="h-4 w-4 animate-spin text-accent-strong" /> : null}
                  {t.name}
                </span>
              </button>
            </li>
          ))}
          {EMAIL_LIBRARY.map((t) => (
            <li key={t.key}>
              <button type="button" disabled={Boolean(creating)} onClick={() => onPickLibrary(t.key)} className="flex w-full flex-col gap-2 rounded-[18px] border border-slate-200 p-2.5 text-left transition hover:-translate-y-px hover:border-accent/60 hover:shadow-md">
                <Thumb design={designs[t.key]} ctx={ctx} />
                <span className="flex items-center gap-2 px-1 text-sm font-semibold text-slate-900">
                  {creating === `lib:${t.key}` ? <Loader2 className="h-4 w-4 animate-spin text-accent-strong" /> : null}
                  {t.name}
                  <span className="ml-auto text-xs font-normal text-slate-500">De Zensya</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
    </SidePanel>
  );
}

// ─── Bajas ───────────────────────────────────────────────────────────────────
function Bajas() {
  const [items, setItems] = useState<Array<{ key: string; name: string; email: string; kind: string; reason: "unsubscribe" | "bounce" | "complaint"; at: string | null }> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch("/api/crm/email/suppressions", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; items?: typeof items; error?: string }) => (j.ok && j.items ? setItems(j.items) : setError(j.error || "No se pudo cargar la lista.")))
      .catch(() => setError("No se pudo cargar la lista."));
  }, []);
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!items) return <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>;
  if (!items.length) return <EmptyState icon={<Ban className="h-5 w-5" strokeWidth={1.9} />} title="Todos quieren seguir recibiendo" text="Quien diga que no a las comunicaciones (desde el enlace de un correo o en su ficha) aparece aquí y no recibe campañas ni correos de flujos." />;
  return (
    <div className="overflow-hidden rounded-[18px] border border-slate-200/70 bg-white">
      <p className="border-b border-slate-100 px-4 py-2.5 text-[13px] text-slate-500">{items.length} {items.length === 1 ? "persona no recibe" : "personas no reciben"} correos de la clínica. Zensya nunca les envía, como pide la ley.</p>
      <ul className="divide-y divide-slate-100">
        {items.map((s, i) => (
          <li key={s.key} className="zs-row-in flex items-center gap-3 px-4 py-2.5" style={{ "--k": Math.min(i, 12) } as CSSProperties}>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500">
              <Ban className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-slate-900">{s.name}</span>
              <span className="block truncate text-xs text-slate-500">{s.email || "Sin correo"} · {s.kind === "patient" ? "Paciente" : "Interesado"}</span>
            </span>
            <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", s.reason === "unsubscribe" ? "bg-slate-100 text-slate-600" : s.reason === "bounce" ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700")}>
              {s.reason === "unsubscribe" ? "Pidió no recibir más" : s.reason === "bounce" ? "El correo no existe" : "Lo marcó como no deseado"}
            </span>
            <span className="text-xs text-slate-500">{s.at ? day(s.at) : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
