"use client";

/**
 * Pestaña «Todas» de Campañas: el plan de cada campaña (WhatsApp, correo, Meta Ads, Google Ads) con
 * objetivo, segmento, fechas, estado y resultados. Las difusiones de correo aparecen aquí también y
 * se abren en su editor. Filtros por canal, estado y texto; duplicar; vista previa por canal.
 * En anuncios los resultados se anotan a mano (todavía sin conexión con Meta ni Google).
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Copy, Eye, Loader2, Mail, Megaphone, MessageCircle, MoreHorizontal, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import { fillVars } from "@/lib/crm/emailDesign";
import {
  CHANNELS,
  CHANNEL_LABEL,
  OBJECTIVES,
  OBJECTIVE_LABEL,
  SAMPLE_VARS,
  STATUSES,
  STATUS_LABEL,
  isAdChannel,
  type CampaignChannel,
  type CampaignRow,
  type CampaignStatus,
} from "@/lib/crm/campaigns";
import { crmInput, EmptyState, Field, Segmented } from "../ui";
import { ImageLibrary } from "./email/ImageLibrary";
import { RichTextField } from "./email/RichTextField";

const STATUS_TONE: Record<CampaignStatus, string> = {
  draft: "bg-slate-100 text-slate-600",
  scheduled: "bg-accent-mist text-accent-strong",
  active: "bg-amber-50 text-amber-700",
  finished: "bg-success-soft text-success",
};
const CHANNEL_ICON: Record<CampaignChannel, typeof Mail> = { whatsapp: MessageCircle, email: Mail, meta_ads: Megaphone, google_ads: Search };
const fmt = (n: number | null) => (n == null ? "—" : n.toLocaleString("es-CL"));
const clp = (n: number | null) => (n == null ? "—" : `$${n.toLocaleString("es-CL")}`);
const day = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("es-CL", { day: "numeric", month: "short" }) : null);
const range = (c: CampaignRow) => {
  const a = day(c.startsAt);
  const b = day(c.endsAt);
  return a && b ? `${a} – ${b}` : a ? `Desde ${a}` : b ? `Hasta ${b}` : "Sin fechas";
};

type ChannelFilter = "all" | CampaignChannel;
type StatusFilter = "all" | CampaignStatus;

export default function Plan({ canManage, clinicName }: { canManage: boolean; clinicName: string }) {
  const toast = useToast();
  const [items, setItems] = useState<CampaignRow[] | null>(null);
  const [q, setQ] = useState("");
  const [channel, setChannel] = useState<ChannelFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [editing, setEditing] = useState<CampaignRow | "new" | null>(null);
  const [preview, setPreview] = useState<CampaignRow | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/crm/campaigns", { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; items?: CampaignRow[]; error?: string } | null;
    if (j?.ok && j.items) setItems(j.items);
    else {
      setItems([]);
      toast({ tone: "error", message: j?.error ?? "No se pudieron cargar las campañas." });
    }
  }, [toast]);
  useEffect(() => {
    void load();
  }, [load]);

  const byChannel = useMemo(() => (items ?? []).filter((c) => channel === "all" || c.channel === channel), [items, channel]);
  const counts = useMemo(() => {
    const out: Record<StatusFilter, number> = { all: byChannel.length, draft: 0, scheduled: 0, active: 0, finished: 0 };
    for (const c of byChannel) out[c.status] += 1;
    return out;
  }, [byChannel]);
  const needle = q.trim().toLowerCase();
  const shown = byChannel.filter((c) => (status === "all" || c.status === status) && (!needle || `${c.name} ${c.segment} ${c.message}`.toLowerCase().includes(needle)));

  const newButton = canManage ? (
    <button type="button" className={btnClass("primary", "sm", "!h-9")} onClick={() => setEditing("new")}>
      <Plus className="h-4 w-4" strokeWidth={2.2} /> Nueva campaña
    </button>
  ) : null;

  if (items === null)
    return (
      <p className="flex items-center gap-2 py-10 text-[13px] text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Cargando campañas…
      </p>
    );

  return (
    <div className="flex flex-col gap-3">
      {!items.length ? (
        <EmptyState
          icon={<Megaphone className="h-5 w-5" strokeWidth={1.9} />}
          title="Todavía no hay campañas"
          text="Planifica cada campaña con su objetivo, canal, segmento y fechas, y anota sus resultados: enviados, abiertos, respuestas y citas generadas. Sirve también para tus anuncios de Meta y Google."
          action={newButton ?? undefined}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
            <label className="flex h-9 w-full items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 transition focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/15 sm:w-[220px]">
              <Search className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.9} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar campaña" aria-label="Buscar campaña" className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-slate-400" />
              {q ? (
                <button type="button" onClick={() => setQ("")} aria-label="Borrar búsqueda" className="grid h-5 w-5 place-items-center rounded-full text-slate-400 hover:bg-slate-100">
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </label>
            <select aria-label="Canal" value={channel} onChange={(e) => setChannel(e.target.value as ChannelFilter)} className={cn(crmInput, "!w-auto")}>
              <option value="all">Todos los canales</option>
              {CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {CHANNEL_LABEL[c]}
                </option>
              ))}
            </select>
            <Segmented
              label="Estado"
              value={status}
              onChange={setStatus}
              items={[{ id: "all" as const, label: "Todas", count: counts.all }, ...STATUSES.map((s) => ({ id: s, label: STATUS_LABEL[s], count: counts[s] }))]}
            />
            <span className="ml-auto">{newButton}</span>
          </div>

          <div className="overflow-visible rounded-[18px] border border-slate-200/70 bg-white">
            <div className="hidden grid-cols-[minmax(0,1.6fr)_100px_96px_96px_96px_96px_36px] gap-4 border-b border-slate-100 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 xl:grid">
              <span>Campaña</span>
              <span>Estado</span>
              <span>Enviados</span>
              <span>Abiertos</span>
              <span>Respuestas</span>
              <span>Citas</span>
              <span />
            </div>
            <ul className="divide-y divide-slate-100">
              {shown.map((c, i) => (
                <Row key={`${c.source}:${c.id}`} c={c} i={i} canManage={canManage} onEdit={() => setEditing(c)} onPreview={() => setPreview(c)} onChanged={load} />
              ))}
              {!shown.length ? <li className="px-4 py-8 text-center text-[13px] text-slate-500">Ninguna campaña con estos filtros.</li> : null}
            </ul>
          </div>
          <p className="text-[12px] text-slate-500">En anuncios, «Enviados» son impresiones y «Abiertos» son clics. Los resultados de Meta y Google se anotan a mano.</p>
        </>
      )}

      {editing ? (
        <Editor
          initial={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
          onPreview={setPreview}
        />
      ) : null}
      {preview ? <Preview c={preview} clinicName={clinicName} onClose={() => setPreview(null)} /> : null}
    </div>
  );
}

function Row({ c, i, canManage, onEdit, onPreview, onChanged }: { c: CampaignRow; i: number; canManage: boolean; onEdit: () => void; onPreview: () => void; onChanged: () => void }) {
  const router = useRouter();
  const Icon = CHANNEL_ICON[c.channel] ?? Megaphone; // un canal antiguo no bota la pantalla
  const ad = isAdChannel(c.channel);
  const open = () => (c.source === "email" ? router.push(`/crm/campanas/correo/${c.id}`) : canManage ? onEdit() : onPreview());
  return (
    <li className="zs-row-in" style={{ "--k": i } as CSSProperties}>
      <div className="group relative grid items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-slate-50/80 xl:grid-cols-[minmax(0,1.6fr)_100px_96px_96px_96px_96px_36px]">
        <button type="button" className="absolute inset-0" aria-label={`Abrir ${c.name}`} onClick={open} />
        <span className="pointer-events-none flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-accent-mist text-accent-strong">
            <Icon className="h-4 w-4" strokeWidth={1.9} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-semibold text-slate-900">{c.name}</span>
            <span className="block truncate text-[12px] text-slate-500">
              {[CHANNEL_LABEL[c.channel] ?? "Otro canal", c.objective ? OBJECTIVE_LABEL[c.objective] : null, c.segment || null, range(c), ad && c.spent != null ? `Gastado ${clp(c.spent)}` : null].filter(Boolean).join(" · ")}
            </span>
          </span>
        </span>
        <span className="pointer-events-none">
          <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", STATUS_TONE[c.status])}>{STATUS_LABEL[c.status]}</span>
        </span>
        <Metric label="Enviados" value={fmt(ad ? c.impressions : c.sent)} />
        <Metric label="Abiertos" value={fmt(ad ? c.clicks : c.opened)} />
        <Metric label="Respuestas" value={fmt(ad ? c.leads : c.replies)} />
        <Metric label="Citas" value={fmt(c.appointments)} />
        <RowMenu c={c} canManage={canManage} onEdit={onEdit} onPreview={onPreview} onChanged={onChanged} />
      </div>
    </li>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <span className="pointer-events-none text-[13px] tabular-nums text-slate-700">
      <span className="mr-1 text-[11px] text-slate-400 xl:hidden">{label}:</span>
      {value}
    </span>
  );
}

function RowMenu({ c, canManage, onEdit, onPreview, onChanged }: { c: CampaignRow; canManage: boolean; onEdit: () => void; onPreview: () => void; onChanged: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const base = c.source === "email" ? `/api/crm/email/${c.id}` : `/api/crm/campaigns/${c.id}`;

  async function act(path: string, method: "POST" | "DELETE", ok: string) {
    setOpen(false);
    const res = await fetch(path, { method }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string; item?: { id: string } } | null;
    if (!res?.ok || !j?.ok) return toast({ tone: "error", message: j?.error ?? "No se pudo completar." });
    toast({ tone: "success", message: ok });
    // Una difusión de correo duplicada se abre en su editor.
    if (c.source === "email" && method === "POST" && j.item?.id) router.push(`/crm/campanas/correo/${j.item.id}`);
    else onChanged();
  }

  const item = "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-50";
  return (
    <div className="relative z-[1]">
      <button type="button" aria-label="Más acciones" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open ? (
        <>
          <button type="button" aria-hidden tabIndex={-1} className="fixed inset-0 z-10 cursor-default" onClick={() => setOpen(false)} />
          <div role="menu" className="zs-in absolute right-0 top-9 z-20 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
            {c.source === "plan" ? (
              <button type="button" role="menuitem" className={item} onClick={() => (setOpen(false), onPreview())}>
                <Eye className="h-4 w-4" /> Vista previa
              </button>
            ) : null}
            {canManage ? (
              <>
                <button type="button" role="menuitem" className={item} onClick={() => (setOpen(false), c.source === "email" ? router.push(`/crm/campanas/correo/${c.id}`) : onEdit())}>
                  <Pencil className="h-4 w-4" /> Editar
                </button>
                <button type="button" role="menuitem" className={item} onClick={() => void act(`${base}/duplicate`, "POST", "Campaña duplicada como borrador.")}>
                  <Copy className="h-4 w-4" /> Duplicar
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className={cn(item, "text-danger hover:bg-danger/5")}
                  onClick={async () => {
                    setOpen(false);
                    if (await confirm({ title: `¿Eliminar «${c.name}»?`, message: "Se borra la campaña y sus resultados anotados.", confirmLabel: "Eliminar", tone: "danger" })) void act(base, "DELETE", "Campaña eliminada.");
                  }}
                >
                  <Trash2 className="h-4 w-4" /> Eliminar
                </button>
              </>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}

// ─── Editor ──────────────────────────────────────────────────────────────────
type Form = {
  name: string;
  objective: string;
  channel: CampaignChannel;
  segment: string;
  status: CampaignStatus;
  startsAt: string;
  endsAt: string;
  message: string;
  imageUrl: string;
  ctaLabel: string;
  ctaUrl: string;
  budget: string;
  spent: string;
  sent: string;
  opened: string;
  replies: string;
  appointments: string;
  impressions: string;
  clicks: string;
  leads: string;
  notes: string;
};

const str = (n: number | null | undefined) => (n == null ? "" : String(n));
function formOf(c: CampaignRow | null): Form {
  return {
    name: c?.name ?? "",
    objective: c?.objective ?? "agendar",
    channel: c?.channel ?? "whatsapp",
    segment: c?.segment ?? "",
    status: c?.status ?? "draft",
    startsAt: c?.startsAt ?? "",
    endsAt: c?.endsAt ?? "",
    message: c?.message ?? "Hola {{nombre}}, ",
    imageUrl: c?.imageUrl ?? "",
    ctaLabel: c?.ctaLabel ?? "",
    ctaUrl: c?.ctaUrl ?? "",
    budget: str(c?.budget),
    spent: str(c?.spent),
    sent: c?.sent ? String(c.sent) : "",
    opened: c?.opened ? String(c.opened) : "",
    replies: c?.replies ? String(c.replies) : "",
    appointments: c?.appointments ? String(c.appointments) : "",
    impressions: c?.impressions ? String(c.impressions) : "",
    clicks: c?.clicks ? String(c.clicks) : "",
    leads: c?.leads ? String(c.leads) : "",
    notes: c?.notes ?? "",
  };
}
const num = (v: string) => (v.trim() === "" ? 0 : Number(v.replace(/\D/g, "")) || 0);
const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v.replace(/\D/g, "")) || 0);

function toRow(f: Form): CampaignRow {
  return {
    id: "draft",
    source: "plan",
    name: f.name || "Campaña sin nombre",
    objective: f.objective as CampaignRow["objective"],
    channel: f.channel,
    segment: f.segment,
    status: f.status,
    startsAt: f.startsAt || null,
    endsAt: f.endsAt || null,
    message: f.message,
    imageUrl: f.imageUrl || null,
    ctaLabel: f.ctaLabel || null,
    ctaUrl: f.ctaUrl || null,
    budget: numOrNull(f.budget),
    spent: numOrNull(f.spent),
    sent: num(f.sent),
    opened: num(f.opened),
    replies: num(f.replies),
    appointments: num(f.appointments),
    impressions: num(f.impressions),
    clicks: num(f.clicks),
    leads: num(f.leads),
    notes: f.notes,
    updatedAt: new Date().toISOString(),
  };
}

function Editor({ initial, onClose, onSaved, onPreview }: { initial: CampaignRow | null; onClose: () => void; onSaved: () => void; onPreview: (c: CampaignRow) => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const start = useMemo(() => formOf(initial), [initial]);
  const [f, setF] = useState<Form>(start);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = JSON.stringify(f) !== JSON.stringify(start);
  const ad = isAdChannel(f.channel);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  // Aviso del navegador si se cierra la pestaña con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function close() {
    if (dirty && !(await confirm({ title: "¿Salir sin guardar?", message: "Los cambios de esta campaña se perderán.", confirmLabel: "Salir sin guardar", tone: "danger" }))) return;
    onClose();
  }

  async function save() {
    setSaving(true);
    setError(null);
    const r = toRow(f);
    const body = {
      ...r,
      name: f.name.trim(),
      startsAt: r.startsAt,
      endsAt: r.endsAt,
    };
    try {
      const res = await fetch(initial ? `/api/crm/campaigns/${initial.id}` : "/api/crm/campaigns", { method: initial ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudo guardar la campaña.");
      toast({ tone: "success", message: initial ? "Cambios guardados." : "Campaña creada." });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la campaña.");
    } finally {
      setSaving(false);
    }
  }

  const n = (k: keyof Form, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <input className={crmInput} inputMode="numeric" value={f[k]} placeholder="0" onChange={(e) => set(k, e.target.value.replace(/[^\d]/g, "").slice(0, 12) as Form[typeof k])} />
    </Field>
  );

  return (
    <div className="fixed inset-0 z-[80] flex justify-end bg-slate-900/30 backdrop-blur-[2px]" onClick={() => void close()}>
      <div role="dialog" aria-label={initial ? "Editar campaña" : "Nueva campaña"} className="zs-in flex h-full w-[min(560px,100vw)] flex-col bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-slate-900">{initial ? initial.name : "Nueva campaña"}</p>
            <p className="text-[12px] text-slate-500">{dirty ? "Cambios sin guardar" : "Sin cambios"}</p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={() => void close()} className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <Group title="Plan">
            <Field label="Nombre">
              <input className={crmInput} maxLength={120} value={f.name} placeholder="Ej.: Controles de marzo" onChange={(e) => set("name", e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Canal">
                <select className={crmInput} value={f.channel} onChange={(e) => set("channel", e.target.value as CampaignChannel)}>
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {CHANNEL_LABEL[c]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Objetivo">
                <select className={crmInput} value={f.objective} onChange={(e) => set("objective", e.target.value)}>
                  {OBJECTIVES.map((o) => (
                    <option key={o} value={o}>
                      {OBJECTIVE_LABEL[o]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label={ad ? "Público" : "Segmento de pacientes"} hint={ad ? "A quién apunta el anuncio (edad, zona, intereses)" : "A quién va, por ejemplo «Pacientes sin cita hace 6 meses»"}>
              <input className={crmInput} maxLength={300} value={f.segment} onChange={(e) => set("segment", e.target.value)} />
            </Field>
            {f.channel === "email" ? (
              <p className="rounded-xl bg-accent-mist/60 px-3 py-2 text-[12.5px] leading-relaxed text-slate-600">
                Para enviar el correo de verdad usa <b>Nueva difusión</b> en la pestaña Correos. Aquí puedes planificarlo y anotar resultados.
              </p>
            ) : f.channel === "whatsapp" ? (
              <p className="rounded-xl bg-accent-mist/60 px-3 py-2 text-[12.5px] leading-relaxed text-slate-600">El envío masivo por WhatsApp se hace desde tu cuenta de WhatsApp Business; aquí planificas el mensaje y anotas los resultados.</p>
            ) : null}
          </Group>

          <Group title="Fechas y estado">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Inicio">
                <input type="date" className={crmInput} value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
              </Field>
              <Field label="Término">
                <input type="date" className={crmInput} value={f.endsAt} min={f.startsAt || undefined} onChange={(e) => set("endsAt", e.target.value)} />
              </Field>
            </div>
            <Field label="Estado" hint="Una programada pasa sola a activa en su fecha de inicio, y a finalizada al terminar">
              <select className={crmInput} value={f.status} onChange={(e) => set("status", e.target.value as CampaignStatus)}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </Field>
          </Group>

          <Group title={ad ? "Anuncio" : "Mensaje"}>
            <Field label={ad ? "Texto del anuncio" : "Mensaje"}>
              <RichTextField value={f.message} maxLength={4000} className="min-h-[130px]" allowed={["nombre", "nombre_completo", "clinica"]} onChange={(v) => set("message", v)} />
            </Field>
            <Field label="Imagen (opcional)">
              <ImageLibrary value={f.imageUrl} onPick={(url) => set("imageUrl", url)} />
            </Field>
            <input className={crmInput} maxLength={1000} value={f.imageUrl} placeholder="O pega la dirección de la imagen (https://…)" aria-label="Dirección de la imagen" onChange={(e) => set("imageUrl", e.target.value)} />
            <div className="grid grid-cols-[1fr_1.4fr] gap-3">
              <Field label="Botón">
                <input className={crmInput} maxLength={40} value={f.ctaLabel} placeholder="Agendar hora" onChange={(e) => set("ctaLabel", e.target.value)} />
              </Field>
              <Field label="Lleva a">
                <input className={crmInput} maxLength={1000} value={f.ctaUrl} placeholder="https://" onChange={(e) => set("ctaUrl", e.target.value)} />
              </Field>
            </div>
          </Group>

          <Group title="Resultados" aside={ad ? "Copia las cifras de Meta o Google" : undefined}>
            {ad ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  {n("budget", "Presupuesto (CLP)")}
                  {n("spent", "Gastado (CLP)")}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {n("impressions", "Impresiones")}
                  {n("clicks", "Clics")}
                  {n("leads", "Interesados (leads)")}
                  {n("appointments", "Citas generadas")}
                </div>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {n("sent", "Enviados")}
                {n("opened", "Abiertos o leídos")}
                {n("replies", "Respuestas")}
                {n("appointments", "Citas generadas")}
              </div>
            )}
            <Field label="Notas">
              <textarea className={cn(crmInput, "!h-20 py-2")} maxLength={2000} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
            </Field>
          </Group>
        </div>

        <div className="flex items-center gap-2 border-t border-slate-100 px-5 py-3">
          {error ? <p className="mr-auto text-[12.5px] text-danger">{error}</p> : <span className="mr-auto" />}
          <button type="button" className={btnClass("quiet", "sm", "!h-9")} onClick={() => onPreview(toRow(f))}>
            <Eye className="h-4 w-4" /> Vista previa
          </button>
          <button type="button" className={btnClass("primary", "sm", "!h-9")} disabled={saving || !f.name.trim() || (initial !== null && !dirty)} onClick={() => void save()}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {initial ? "Guardar cambios" : "Crear campaña"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Group({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section className="mb-5 flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{title}</h3>
        {aside ? <span className="text-[11.5px] text-slate-400">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

// ─── Vista previa por canal ──────────────────────────────────────────────────
/** Pasa el formato del editor (**negrita**, *cursiva*, [texto](url)) al de WhatsApp. */
const toWhatsApp = (s: string) =>
  s
    .replace(/\*\*([^*]+)\*\*/g, "\u0000$1\u0000")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1_$2_")
    .replace(/\u0000/g, "*")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1: $2");
const plain = (s: string) => s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*\n]+)\*/g, "$1").replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1");

function Preview({ c, clinicName, onClose }: { c: CampaignRow; clinicName: string; onClose: () => void }) {
  const text = fillVars(c.message, { name: SAMPLE_VARS.nombre_completo, clinicName });
  const host = (() => {
    try {
      return c.ctaUrl ? new URL(c.ctaUrl).hostname.replace(/^www\./, "") : "tusitio.cl";
    } catch {
      return "tusitio.cl";
    }
  })();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  /* eslint-disable @next/next/no-img-element */
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-label="Vista previa de la campaña" className="zs-in flex max-h-[92vh] w-[min(460px,96vw)] flex-col overflow-hidden rounded-[22px] bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-slate-900">{c.name}</p>
            <p className="text-[12px] text-slate-500">
              {CHANNEL_LABEL[c.channel]} · así lo verá «{SAMPLE_VARS.nombre}» (datos de ejemplo)
            </p>
          </div>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto bg-slate-100 p-5">
          {c.channel === "whatsapp" ? (
            <div className="flex flex-col gap-2 rounded-xl bg-[#e5ddd5] p-4">
              <div className="max-w-[88%] self-start overflow-hidden rounded-lg rounded-tl-none bg-white text-[13.5px] leading-relaxed text-slate-800 shadow-sm">
                {c.imageUrl ? <img src={c.imageUrl} alt="" className="block max-h-72 w-full object-cover" /> : null}
                <p className="whitespace-pre-wrap px-2.5 py-2">{toWhatsApp(text) || "Sin mensaje"}</p>
                {c.ctaLabel && c.ctaUrl ? <p className="border-t border-slate-100 px-2.5 py-2 text-center text-[13px] font-semibold text-sky-600">{c.ctaLabel}</p> : null}
              </div>
            </div>
          ) : c.channel === "meta_ads" ? (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center gap-2 px-3 py-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-accent text-[12px] font-bold text-ink">{clinicName.slice(0, 1)}</span>
                <span>
                  <span className="block text-[13px] font-semibold text-slate-900">{clinicName}</span>
                  <span className="block text-[11px] text-slate-500">Publicidad</span>
                </span>
              </div>
              <p className="whitespace-pre-wrap px-3 pb-2 text-[13.5px] leading-relaxed text-slate-800">{plain(text) || "Sin texto"}</p>
              {c.imageUrl ? <img src={c.imageUrl} alt="" className="block aspect-square w-full object-cover" /> : <div className="grid aspect-[1.91/1] place-items-center bg-slate-100 text-[12px] text-slate-400">Sin imagen</div>}
              <div className="flex items-center justify-between gap-3 bg-slate-50 px-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-[11px] uppercase text-slate-500">{host}</span>
                  <span className="block truncate text-[13px] font-semibold text-slate-900">{c.name}</span>
                </span>
                <span className="shrink-0 rounded-md bg-slate-200 px-3 py-1.5 text-[12.5px] font-semibold text-slate-800">{c.ctaLabel || "Más información"}</span>
              </div>
            </div>
          ) : c.channel === "google_ads" ? (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-[12px] text-slate-800">
                <b>Patrocinado</b> · {host}
              </p>
              <p className="mt-1 text-[18px] leading-snug text-[#1a0dab]">
                {c.name} | {clinicName}
              </p>
              <p className="mt-1 text-[13px] leading-relaxed text-slate-600">{plain(text).slice(0, 180) || "Sin descripción"}</p>
              {c.ctaLabel ? <p className="mt-2 text-[13px] text-[#1a0dab]">{c.ctaLabel}</p> : null}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              {c.imageUrl ? <img src={c.imageUrl} alt="" className="block w-full object-cover" /> : null}
              <div className="p-4">
                <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-slate-700">{plain(text) || "Sin mensaje"}</p>
                {c.ctaLabel && c.ctaUrl ? (
                  <p className="mt-3 text-center">
                    <span className="inline-block rounded-full bg-accent px-5 py-2 text-[13.5px] font-bold text-ink">{c.ctaLabel}</span>
                  </p>
                ) : null}
              </div>
            </div>
          )}
          {c.segment ? <p className="mt-3 text-[12px] text-slate-500">Va a: {c.segment}</p> : null}
        </div>
      </div>
    </div>
  );
  /* eslint-enable @next/next/no-img-element */
}
