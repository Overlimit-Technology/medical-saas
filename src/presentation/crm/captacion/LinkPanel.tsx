"use client";

/**
 * Detalle de un enlace corto con QR, al costado (D-174): destino editable (formulario, reserva online,
 * evento, promoción o una dirección), límite de usos y vencimiento opcionales, y escaneos por día.
 * Con límite de usos sirve como enlace de reserva personal.
 */
import { DateField } from "@/presentation/ui/DateField";
import { useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { Copy, Trash2 } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { SidePanel } from "@/presentation/ui";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import type { LinkDto } from "@/server/crm/CaptureService";
import { crmInput, Field, PanelTabs, Section, Switch } from "../ui";
import Qr from "./Qr";

type Option = { id: string; label: string };
type Target = LinkDto["target"];
export type LinkTargets = { forms: Option[]; events: Option[]; promotions: Option[]; bookingReady: boolean };

export const TARGET_LABEL: Record<Target, string> = { form: "Formulario", booking: "Reserva online", event: "Evento", promotion: "Promoción", url: "Otra dirección" };

export function linkStatus(l: LinkDto): { label: string; tone: string } {
  if (!l.active) return { label: "Pausado", tone: "bg-slate-100 text-slate-500" };
  if (l.expiresAt && l.expiresAt < new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" })) return { label: "Vencido", tone: "bg-slate-100 text-slate-500" };
  if (l.maxUses != null && l.scans >= l.maxUses) return { label: "Sin usos", tone: "bg-amber-50 text-amber-700" };
  return { label: "Activo", tone: "bg-success-soft text-success" };
}

export type LinkPreset = { name: string; target: "booking"; maxUses: string };

export default function LinkPanel({ open, link, pending, targets, canManage, preset, onClose, onCreated }: {
  open: boolean;
  preset?: LinkPreset;
  pending?: boolean;
  link: LinkDto | null;
  targets: LinkTargets;
  canManage: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [tab, setTab] = useState<"qr" | "settings">(link ? "qr" : "settings");
  useEffect(() => setTab(link ? "qr" : "settings"), [link?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      width={600}
      title={link ? link.name : "Nuevo enlace"}
      description={link ? `${TARGET_LABEL[link.target]} · ${link.scans} ${link.scans === 1 ? "escaneo" : "escaneos"}` : "Un enlace corto con su QR. El destino se puede cambiar después."}
    >
      {link ? (
        <PanelTabs label="Secciones del enlace" value={tab} onChange={setTab} tabs={[{ id: "qr", label: "QR y escaneos" }, ...(canManage ? [{ id: "settings" as const, label: "Ajustes" }] : [])]} />
      ) : null}
      <div key={`${link?.id ?? "nuevo"}-${tab}`} className="zs-in">
        {pending ? <p className="flex items-center gap-2 py-10 text-[13px] text-slate-500"><span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-200 border-t-accent" /> Abriendo…</p> : null}
        {link && tab === "qr" ? <QrTab link={link} /> : null}
        {!pending && (!link || tab === "settings") && canManage ? <Settings link={link} preset={link ? undefined : preset} targets={targets} onSaved={(id) => (link ? setTab("qr") : onCreated(id))} onDeleted={onClose} /> : null}
      </div>
    </SidePanel>
  );
}

function QrTab({ link }: { link: LinkDto }) {
  const toast = useToast();
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  if (!origin) return null;
  const url = `${origin}/q/${link.code}`;
  // Últimos 14 días, también los que no tuvieron escaneos.
  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() - (13 - i) * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Santiago" }));
  const counts = days.map((d) => link.days.find((x) => x.day === d)?.count ?? 0);
  const max = Math.max(1, ...counts);
  const status = linkStatus(link);
  return (
    <>
      <Section title="Enlace corto" aside={<span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", status.tone)}>{status.label}</span>}>
        <div className="flex items-center gap-1.5">
          <input readOnly value={url} aria-label="Enlace corto" className={cn(crmInput, "font-mono text-[12.5px]")} onFocus={(e) => e.currentTarget.select()} />
          <button
            type="button"
            className={btnClass("quiet", "sm", "!h-9 shrink-0")}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                toast({ tone: "success", message: "Enlace copiado." });
              } catch {
                toast({ tone: "error", message: "No se pudo copiar." });
              }
            }}
          >
            <Copy className="h-4 w-4" strokeWidth={1.9} /> Copiar
          </button>
        </div>
        <p className="mt-2 text-[12px] text-slate-500">
          {link.maxUses != null ? `${link.scans} de ${link.maxUses} usos` : "Sin límite de usos"}
          {link.expiresAt ? ` · vence el ${new Date(`${link.expiresAt}T12:00:00Z`).toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "UTC" })}` : ""}
        </p>
      </Section>
      <Section title="Código QR">
        <Qr value={url} fileName={`qr-${link.code}`} />
      </Section>
      <Section title="Escaneos de los últimos 14 días">
        <div className="flex h-24 items-end gap-1.5" role="img" aria-label={`Escaneos por día: ${counts.join(", ")}`}>
          {counts.map((c, i) => (
            <span key={days[i]} className="group relative flex h-full flex-1 flex-col justify-end">
              <span
                className={cn("zs-col-grow block w-full rounded-t-md", c ? "bg-accent" : "bg-slate-100")}
                style={{ height: `${c ? Math.max(8, (c / max) * 100) : 4}%`, animationDelay: `${i * 35}ms` } as CSSProperties}
              />
              <span className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 rounded-md bg-slate-900 px-1.5 py-0.5 text-[11px] text-white group-hover:block">{c}</span>
            </span>
          ))}
        </div>
        <div className="mt-1.5 flex justify-between text-[11px] text-slate-400">
          <span>hace 14 días</span>
          <span>hoy</span>
        </div>
      </Section>
    </>
  );
}

function Settings({ link, preset, targets, onSaved, onDeleted }: { link: LinkDto | null; preset?: LinkPreset; targets: LinkTargets; onSaved: (id: string) => void; onDeleted: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [d, setD] = useState({
    name: link?.name ?? preset?.name ?? "",
    target: (link?.target ?? preset?.target ?? (targets.forms.length ? "form" : targets.bookingReady ? "booking" : "url")) as Target,
    targetRef: link?.targetRef ?? "",
    url: link?.url ?? "",
    maxUses: link?.maxUses != null ? String(link.maxUses) : preset?.maxUses ?? "",
    expiresAt: link?.expiresAt ?? "",
    active: link?.active ?? true,
  });
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((cur) => ({ ...cur, [k]: v }));
  const options = d.target === "form" ? targets.forms : d.target === "event" ? targets.events : d.target === "promotion" ? targets.promotions : [];

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy("save");
    try {
      const body = { ...d, targetRef: d.targetRef || null, maxUses: d.maxUses ? Number(d.maxUses) : null, expiresAt: d.expiresAt || null };
      const res = await fetch(link ? `/api/crm/links/${link.id}` : "/api/crm/links", { method: link ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; item?: { id: string } } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error || "No se pudo guardar.");
      toast({ tone: "success", message: link ? "Enlace guardado." : "Enlace creado. Descarga su QR." });
      router.refresh();
      onSaved(data.item?.id ?? link?.id ?? "");
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!link || !(await confirm({ title: `¿Eliminar «${link.name}»?`, message: "Los QR impresos dejarán de funcionar.", confirmLabel: "Eliminar", tone: "danger" }))) return;
    setBusy("delete");
    try {
      const res = await fetch(`/api/crm/links/${link.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      toast({ tone: "success", message: "Enlace eliminado." });
      onDeleted();
      router.refresh();
    } catch {
      toast({ tone: "error", message: "No se pudo eliminar." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-5">
      <Field label="Nombre" hint="Ej.: Afiche recepción, Volante feria de salud">
        <input className={crmInput} required maxLength={80} value={d.name} onChange={(e) => set("name", e.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Lleva a">
          <select className={crmInput} value={d.target} onChange={(e) => setD((cur) => ({ ...cur, target: e.target.value as Target, targetRef: "" }))}>
            <option value="form">{TARGET_LABEL.form}</option>
            <option value="booking" disabled={!targets.bookingReady}>
              {TARGET_LABEL.booking}
              {targets.bookingReady ? "" : " (desactivada)"}
            </option>
            <option value="event">{TARGET_LABEL.event}</option>
            <option value="promotion">{TARGET_LABEL.promotion}</option>
            <option value="url">{TARGET_LABEL.url}</option>
          </select>
        </Field>
        {d.target === "url" ? (
          <Field label="Dirección">
            <input className={crmInput} type="url" required placeholder="https://" value={d.url} onChange={(e) => set("url", e.target.value)} />
          </Field>
        ) : d.target === "booking" ? (
          <Field label="Destino">
            <input className={crmInput} disabled value="Reserva online de la sede" />
          </Field>
        ) : (
          <Field label={TARGET_LABEL[d.target]}>
            <select className={crmInput} required value={d.targetRef} onChange={(e) => set("targetRef", e.target.value)}>
              <option value="">{options.length ? "Elige…" : "No hay disponibles"}</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Límite de usos (opcional)" hint="Útil para un enlace de reserva personal">
          <input className={crmInput} type="number" min={1} max={100000} value={d.maxUses} onChange={(e) => set("maxUses", e.target.value)} placeholder="Sin límite" />
        </Field>
        <Field label="Vence (opcional)">
          <DateField value={d.expiresAt} onChange={(v) => set("expiresAt", v)} />
        </Field>
      </div>
      <label className="flex items-center gap-2.5 text-[13px] text-slate-700">
        <Switch checked={d.active} onChange={(v) => set("active", v)} label="Enlace activo" /> Enlace activo
      </label>
      <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-4">
        <button className={btnClass("primary", "sm", "!h-9")} disabled={!!busy}>
          {busy === "save" ? "Guardando…" : link ? "Guardar cambios" : "Crear enlace"}
        </button>
        {link ? (
          <button type="button" className={btnClass("danger", "sm", "!h-9")} onClick={remove} disabled={!!busy}>
            <Trash2 className="h-4 w-4" strokeWidth={1.9} /> Eliminar
          </button>
        ) : null}
      </div>
    </form>
  );
}
