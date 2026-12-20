"use client";

/**
 * Captación del CRM (fase 3) con el diseño de Interesados: línea de cifras, dos vistas (Formularios y
 * Enlaces con QR) y una tarjeta por elemento; el detalle se abre al costado.
 */
import { useMemo, useState, type CSSProperties } from "react";
import { FileText, Link2, Plus, QrCode } from "lucide-react";
import { conversionRate } from "@/lib/crm/formViews";
import type { FormDto, LinkDto } from "@/server/crm/CaptureService";
import { cn } from "@/presentation/ui/cn";
import { Odometer } from "@/presentation/ui/Odometer";
import { btnClass } from "@/presentation/ui/zs";
import { cardClass, CrmHeader, EmptyState, Segmented } from "../ui";
import FormPanel from "./FormPanel";
import LinkPanel, { linkStatus, TARGET_LABEL, type LinkPreset } from "./LinkPanel";

type Option = { id: string; label: string };
type View = "forms" | "links";
type Panel = { kind: "form" | "link"; id: string | null } | null;

/** Enlace de reserva de un solo uso, abierto desde Calendario (?nuevo=reserva-uso). */
const ONCE_BOOKING: LinkPreset = { name: "Reserva de un uso", target: "booking", maxUses: "1" };

export default function Captacion({ forms, links, columns, events, promotions, bookingReady, canManage, startOnceBooking = false }: {
  startOnceBooking?: boolean;
  forms: FormDto[];
  links: LinkDto[];
  columns: Option[];
  events: Option[];
  promotions: Option[];
  bookingReady: boolean;
  canManage: boolean;
}) {
  const [view, setView] = useState<View>(startOnceBooking ? "links" : "forms");
  const [panel, setPanel] = useState<Panel>(startOnceBooking ? { kind: "link", id: null } : null);
  const totals = useMemo(
    () => ({
      activeForms: forms.filter((f) => f.active).length,
      submissions: forms.reduce((a, f) => a + f.submissions, 0),
      scans14: links.reduce((a, l) => a + l.days.reduce((b, d) => b + d.count, 0), 0),
    }),
    [forms, links],
  );
  const openForm = panel?.kind === "form" && panel.id ? forms.find((f) => f.id === panel.id) ?? null : null;
  const openLink = panel?.kind === "link" && panel.id ? links.find((l) => l.id === panel.id) ?? null : null;
  const targets = { forms: forms.map((f) => ({ id: f.id, label: f.name })), events, promotions, bookingReady };

  return (
    <div className="flex flex-col gap-4">
      <CrmHeader
        title="Captación"
        line={
          <>
            <b className="font-semibold text-slate-800">
              <Odometer value={totals.activeForms} />
            </b>{" "}
            {totals.activeForms === 1 ? "formulario activo" : "formularios activos"} · <b className="font-semibold text-slate-800">{totals.submissions}</b> envíos ·{" "}
            <b className="font-semibold text-slate-800">{totals.scans14}</b> escaneos en 14 días
          </>
        }
        actions={
          canManage ? (
            <>
              <button type="button" className={btnClass("quiet", "sm", "!h-9")} onClick={() => setPanel({ kind: "link", id: null })}>
                <QrCode className="h-4 w-4" strokeWidth={1.9} /> Nuevo enlace
              </button>
              <button type="button" className={btnClass("primary", "sm", "!h-9")} onClick={() => setPanel({ kind: "form", id: null })}>
                <Plus className="h-4 w-4" strokeWidth={2.2} /> Nuevo formulario
              </button>
            </>
          ) : null
        }
      />

      <Segmented
        label="Vista"
        value={view}
        onChange={setView}
        items={[
          { id: "forms", label: "Formularios", count: forms.length },
          { id: "links", label: "Enlaces y QR", count: links.length },
        ]}
      />

      {view === "forms" ? (
        forms.length ? (
          <ul key="forms" className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {forms.map((f, i) => (
              <li key={f.id} className="zs-row-in" style={{ "--k": i } as CSSProperties}>
                <FormCard form={f} onOpen={() => setPanel({ kind: "form", id: f.id })} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<FileText className="h-5 w-5" strokeWidth={1.9} />}
            title="Todavía no hay formularios"
            text="Un formulario de contacto para Instagram, tu sitio o un QR. Cada envío entra a Interesados con su consentimiento, y una automatización puede responder sola."
            action={
              canManage ? (
                <button type="button" className={btnClass("primary", "sm", "!h-9")} onClick={() => setPanel({ kind: "form", id: null })}>
                  <Plus className="h-4 w-4" /> Nuevo formulario
                </button>
              ) : undefined
            }
          />
        )
      ) : links.length ? (
        <ul key="links" className="flex flex-col gap-2">
          {links.map((l, i) => (
            <li key={l.id} className="zs-row-in" style={{ "--k": i } as CSSProperties}>
              <LinkRow link={l} label={labelFor(l, targets)} onOpen={() => setPanel({ kind: "link", id: l.id })} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<Link2 className="h-5 w-5" strokeWidth={1.9} />}
          title="Todavía no hay enlaces"
          text="Un enlace corto con su código QR para afiches, volantes o tarjetas. Cuenta los escaneos, y el destino se puede cambiar sin reimprimir."
          action={
            canManage ? (
              <button type="button" className={btnClass("primary", "sm", "!h-9")} onClick={() => setPanel({ kind: "link", id: null })}>
                <Plus className="h-4 w-4" /> Nuevo enlace
              </button>
            ) : undefined
          }
        />
      )}

      <FormPanel open={panel?.kind === "form"} form={openForm} pending={Boolean(panel?.kind === "form" && panel.id && !openForm)} columns={columns} canManage={canManage} onClose={() => setPanel(null)} onCreated={(id) => setPanel({ kind: "form", id })} />
      <LinkPanel open={panel?.kind === "link"} link={openLink} pending={Boolean(panel?.kind === "link" && panel.id && !openLink)} targets={targets} canManage={canManage} preset={startOnceBooking ? ONCE_BOOKING : undefined} onClose={() => setPanel(null)} onCreated={(id) => setPanel({ kind: "link", id })} />
    </div>
  );
}

function labelFor(l: LinkDto, t: { forms: Option[]; events: Option[]; promotions: Option[] }) {
  const list = l.target === "form" ? t.forms : l.target === "event" ? t.events : l.target === "promotion" ? t.promotions : null;
  const name = list?.find((o) => o.id === l.targetRef)?.label;
  if (l.target === "url") return l.url.replace(/^https?:\/\//, "");
  return name ? `${TARGET_LABEL[l.target]} · ${name}` : TARGET_LABEL[l.target];
}

function FormCard({ form: f, onOpen }: { form: FormDto; onOpen: () => void }) {
  const rate = conversionRate(f.submissions, f.views) ?? 0;
  return (
    <button type="button" onClick={onOpen} className={cardClass}>
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold text-slate-900">{f.name}</span>
          <span className="block truncate text-[12.5px] text-slate-500">{f.title}</span>
        </span>
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", f.active ? "bg-success-soft text-success" : "bg-slate-100 text-slate-500")}>{f.active ? "Activo" : "Pausado"}</span>
      </span>
      <span className="grid grid-cols-3 gap-2 text-center">
        {[
          ["Vistas únicas", f.views],
          ["Envíos", f.submissions],
          ["Conversión", `${rate}%`],
        ].map(([k, v]) => (
          <span key={k as string} className="rounded-xl bg-slate-50 px-2 py-2">
            <span className="block font-display text-[18px] font-bold leading-none text-slate-900">{v}</span>
            <span className="mt-1 block text-[11px] text-slate-500">{k}</span>
          </span>
        ))}
      </span>
      <span className="h-1.5 overflow-hidden rounded-full bg-slate-100">
        <span className="zs-bar-grow block h-full rounded-full bg-accent" style={{ width: `${Math.max(rate, f.submissions ? 3 : 0)}%` }} />
      </span>
      <span className="text-[12px] text-slate-500">
        {f.fields.length} campos{f.tags.length ? ` · ${f.tags.join(", ")}` : ""}
      </span>
    </button>
  );
}

function LinkRow({ link: l, label, onOpen }: { link: LinkDto; label: string; onOpen: () => void }) {
  const status = linkStatus(l);
  const last7 = l.days.slice(-7).reduce((a, d) => a + d.count, 0);
  return (
    <button type="button" onClick={onOpen} className={cardClass.replace("flex-col gap-3", "flex-row items-center gap-4").replace("p-4", "px-4 py-3")}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-mist text-accent-strong">
        <QrCode className="h-5 w-5" strokeWidth={1.9} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-[14.5px] font-semibold text-slate-900">{l.name}</span>
          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", status.tone)}>{status.label}</span>
        </span>
        <span className="block truncate text-[12.5px] text-slate-500">
          <span className="font-mono">/q/{l.code}</span> → {label}
        </span>
      </span>
      <span className="hidden shrink-0 text-right sm:block">
        <span className="block font-display text-[18px] font-bold leading-none text-slate-900">{l.scans}</span>
        <span className="text-[11px] text-slate-500">{last7} esta semana</span>
      </span>
    </button>
  );
}
