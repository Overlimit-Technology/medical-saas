"use client";

/**
 * Detalle de un contacto, al costado: cómo contactarlo, si acepta comunicaciones, etiquetas, su
 * recorrido (origen, etapa, citas: solo fechas) y posibles duplicados. Nada clínico (Ley 20.584).
 */
import Link from "next/link";
import { useState, type CSSProperties, type ReactNode } from "react";
import { CONSENT_CHANNELS, type ConsentChannel } from "@/lib/crm/contacts";
import { ArrowUpRight, GitMerge, Mail, Phone, PhoneCall, X } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { PanelTabs } from "../ui";
import { FieldsTab, LinkedTab, type FieldDef } from "./extras";
import { LIFECYCLE_LABEL, type ContactDTO } from "@/lib/crm/contacts";
import { ENGAGEMENT_TIER_LABEL, ENGAGEMENT_TIER_TONE } from "@/lib/crm/engagement";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import { ChannelIcon } from "@/presentation/interesados/components/channels";
import { ago, calendarDay, initialsOf } from "@/presentation/interesados/leadInsights";
import type { LeadChannel } from "@/domain/leads/entities/Lead";
import { channelLabel } from "./useContacts";
import { LifecycleChip, ScoreBar, TagChips, TagPicker } from "./parts";

const LONG_DATE = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", year: "numeric" });
const longDate = (iso: string) => LONG_DATE.format(new Date(iso));

type Props = {
  contact: ContactDTO;
  byKey: Map<string, ContactDTO>;
  allTags: string[];
  canPatients: boolean;
  now: Date;
  onClose: () => void;
  onConsent: (key: string, value: boolean | null) => void;
  onChannel: (key: string, channel: ConsentChannel, granted: boolean) => void;
  onTags: (keys: string[], add: string[], remove: string[]) => Promise<boolean>;
  onOpen: (key: string) => void;
  onCall: (key: string) => void;
  /** D-181: campos personalizados, recarga y edición de campos. */
  fieldDefs: FieldDef[];
  onReload: () => void;
  onManageFields: () => void;
};

export default function ContactDrawer({ contact: c, byKey, allTags, canPatients, now, onClose, onConsent, onChannel, onTags, onOpen, onCall, fieldDefs, onReload, onManageFields }: Props) {
  const [tab, setTab] = useState<"data" | "linked" | "fields">("data");
  const toast = useToast();
  const confirm = useConfirm();
  async function merge(otherKey: string) {
    const other = byKey.get(otherKey);
    if (!other) return;
    // Se mantiene el paciente si hay uno; si no, este contacto.
    const keep = other.kind === "patient" && c.kind === "lead" ? other : c;
    const drop = keep.key === c.key ? other : c;
    const ok = await confirm({
      title: "¿Fusionar estos contactos?",
      message:
        keep.kind === "patient"
          ? `«${drop.name}» quedará vinculado al paciente «${keep.name}» y se verá una sola vez.`
          : `Todo lo de «${drop.name}» (notas, mensajes, tareas, etiquetas) pasa a «${keep.name}» y «${drop.name}» se borra.`,
      confirmLabel: "Fusionar",
    });
    if (!ok) return;
    const res = await fetch("/api/crm/contacts/merge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keep: keep.key, remove: drop.key }) });
    const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; key?: string } | null;
    if (!res.ok || !j?.ok) return toast({ tone: "error", message: j?.error || "No se pudieron fusionar." });
    toast({ tone: "success", message: "Contactos fusionados." });
    onReload();
    if (j.key) onOpen(j.key);
  }
  const phone = c.phone.replace(/[^0-9]/g, "");
  const editable = c.kind === "lead" || canPatients;
  const consentOptions: Array<{ v: boolean | null; label: string }> = [
    { v: true, label: "Sí" },
    { v: false, label: "No" },
    { v: null, label: "Sin respuesta" },
  ];

  return (
    <aside
      key={c.key}
      aria-label={`Contacto: ${c.name}`}
      className="zs-drawer-in absolute inset-y-0 right-0 z-30 flex w-full max-w-[400px] flex-col overflow-hidden rounded-l-[22px] border-l border-slate-200/80 bg-white shadow-[0_24px_60px_-20px_rgba(13,27,42,.45)]"
    >
      <header className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-slate-100 text-[13px] font-semibold text-slate-600">{initialsOf(c.name)}</span>
        <div className="min-w-0 flex-1">
          <h2 data-pii className="truncate font-display text-[17px] font-bold tracking-[-0.3px] text-slate-900">{c.name}</h2>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-[12px] text-slate-500">{c.kind === "patient" ? "Paciente" : "Interesado"}</span>
            <LifecycleChip value={c.lifecycle} />
            <span className={cn("rounded-full px-2 py-px text-[10.5px] font-bold tabular-nums", ENGAGEMENT_TIER_TONE[c.tier])}>
              {c.score} · {ENGAGEMENT_TIER_LABEL[c.tier]}
            </span>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700">
          <X className="h-4 w-4" strokeWidth={2} />
        </button>
      </header>

      {/* Acciones */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-5 py-3">
        {phone ? (
          <>
            <a href={`tel:${c.phone.replace(/[^+0-9]/g, "")}`} className={btnClass("quiet", "sm", "!h-8")}>
              <Phone className="h-3.5 w-3.5" strokeWidth={2} /> Llamar
            </a>
            <a href={`https://wa.me/${phone}`} target="_blank" rel="noopener noreferrer" className={btnClass("quiet", "sm", "!h-8")}>
              <ChannelIcon channel="whatsapp" className="h-3.5 w-3.5" /> WhatsApp
            </a>
          </>
        ) : null}
        {c.email ? (
          <a href={`mailto:${c.email}`} className={btnClass("quiet", "sm", "!h-8")}>
            <Mail className="h-3.5 w-3.5" strokeWidth={2} /> Correo
          </a>
        ) : null}
        {phone && editable ? (
          <button type="button" onClick={() => onCall(c.key)} className={btnClass("quiet", "sm", "!h-8")}>
            <PhoneCall className="h-3.5 w-3.5" strokeWidth={2} /> Registrar llamada
          </button>
        ) : null}
      </div>

      <div className="px-5 pt-3">
        <PanelTabs
          label="Secciones del contacto"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "data", label: "Datos" },
            { id: "linked", label: "Vinculados" },
            { id: "fields", label: "Campos" },
          ]}
        />
      </div>

      {tab === "linked" ? (
        <div key="linked" className="zs-in flex-1 overflow-y-auto px-5 pb-4">
          <LinkedTab contactKey={c.key} />
        </div>
      ) : tab === "fields" ? (
        <div key="fields" className="zs-in flex-1 overflow-y-auto px-5 pb-4">
          <FieldsTab contactKey={c.key} defs={fieldDefs} values={c.fields ?? {}} editable={editable} onSaved={onReload} onManage={onManageFields} />
        </div>
      ) : (
      <div key="data" className="zs-in flex-1 space-y-5 overflow-y-auto px-5 pb-4">
        <Section title="Interacción">
          <ScoreBar score={c.score} tier={c.tier} />
          <p className="mt-1.5 text-[12px] leading-relaxed text-slate-500">
            Suma mensajes, notas, avances de etapa, citas y eventos. Cada punto pierde la mitad de su valor a los 14 días: sin novedades, el puntaje baja solo.
          </p>
        </Section>

        {c.kind === "lead" || c.kind === "patient" ? (
          <Section title="Por canal">
            <div className="flex flex-wrap gap-1.5">
              {CONSENT_CHANNELS.map((ch) => {
                const granted = c.channels[ch.key] === true;
                return (
                  <button
                    key={ch.key}
                    type="button"
                    aria-pressed={granted}
                    disabled={!editable}
                    onClick={() => onChannel(c.key, ch.key, !granted)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-[12.5px] font-medium transition-colors",
                      granted ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-500 hover:text-slate-900",
                    )}
                  >
                    {granted ? "✓ " : ""}{ch.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[12px] text-slate-500">
              Marca los canales que {c.kind === "patient" ? "el paciente" : "el interesado"} aceptó. Si desmarcas uno, queda registrado que pidió no recibir por ese canal: tampoco le llegarán avisos de citas por ahí. Cada cambio queda en auditoría.
            </p>
          </Section>
        ) : null}

        <Section title="Acepta comunicaciones">
          <div role="radiogroup" aria-label="Acepta comunicaciones" className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-0.5">
            {consentOptions.map((o) => {
              const on = c.consent === o.v;
              return (
                <button
                  key={String(o.v)}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!editable}
                  onClick={() => !on && onConsent(c.key, o.v)}
                  className={cn(
                    "rounded-full px-3 py-1 text-[12.5px] font-medium transition-[background-color,color,box-shadow] duration-300",
                    on
                      ? o.v === true
                        ? "bg-white text-success shadow-sm"
                        : o.v === false
                          ? "bg-white text-danger shadow-sm"
                          : "bg-white text-slate-800 shadow-sm"
                      : "text-slate-500 hover:text-slate-900",
                  )}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[12px] text-slate-500">
            {c.consent === null ? "Nunca se le preguntó: los envíos masivos no le llegan." : c.consentAt ? `Registrado el ${longDate(c.consentAt)}.` : null}
          </p>
        </Section>

        <Section title="Etiquetas">
          <div className="flex flex-wrap items-center gap-1.5">
            <TagChips tags={c.tags} max={30} onRemove={editable ? (t) => void onTags([c.key], [], [t]) : undefined} />
            {editable ? <TagPicker allTags={allTags.filter((t) => !c.tags.includes(t))} label="Agregar" onPick={(t) => onTags([c.key], [t], [])} /> : null}
          </div>
        </Section>

        <Section title="Recorrido">
          <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-2 text-[12.5px]">
            {c.channel ? (
              <Row label="Origen">
                <span className="inline-flex items-center gap-1.5">
                  <ChannelIcon channel={c.channel as LeadChannel} className="h-3.5 w-3.5" />
                  {channelLabel(c.channel)}
                </span>
              </Row>
            ) : null}
            {c.stage ? (
              <Row label="Etapa">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c.stage.color }} />
                  {c.stage.pipeline ? `${c.stage.pipeline} · ` : ""}
                  {c.stage.name}
                </span>
              </Row>
            ) : null}
            <Row label="Llegó">{longDate(c.createdAt)}</Row>
            <Row label="Último contacto">{c.lastTouchAt ? `${ago(c.lastTouchAt, now)} (${longDate(c.lastTouchAt)})` : "Sin contacto registrado"}</Row>
            {c.followUpDate ? <Row label="Seguimiento">{LONG_DATE.format(calendarDay(c.followUpDate))}</Row> : null}
            {c.kind === "patient" ? (
              <>
                <Row label="Atenciones (24 meses)">{c.visits}</Row>
                {c.lastVisitAt ? <Row label="Última atención">{longDate(c.lastVisitAt)}</Row> : null}
                <Row label="Próxima cita">{c.nextVisitAt ? longDate(c.nextVisitAt) : "Sin cita agendada"}</Row>
              </>
            ) : null}
          </dl>
        </Section>

        {c.dup.length ? (
          <Section title="Posibles duplicados">
            <ul className="space-y-1">
              {c.dup.map((k, i) => {
                const d = byKey.get(k);
                if (!d) return null;
                const canMerge = editable && !(d.kind === "patient" && c.kind === "patient") && (d.kind === "lead" || canPatients);
                return (
                  <li key={k} className="zs-pop-item flex items-center gap-1.5" style={{ "--k": i } as CSSProperties}>
                    <button type="button" onClick={() => onOpen(k)} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200/80 px-3 py-2 text-left transition-colors hover:bg-slate-50">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-slate-900">{d.name}</span>
                        <span className="block truncate text-[11.5px] text-slate-500">
                          {d.kind === "patient" ? "Paciente" : "Interesado"} · {LIFECYCLE_LABEL[d.lifecycle]} · {d.phone || d.email}
                        </span>
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400" strokeWidth={2} />
                    </button>
                    {canMerge ? (
                      <button type="button" title="Fusionar" aria-label={`Fusionar con ${d.name}`} onClick={() => void merge(k)} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200/80 text-slate-500 transition-colors hover:border-accent hover:bg-accent-mist/40 hover:text-accent-strong">
                        <GitMerge className="h-4 w-4" />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <p className="mt-1.5 text-[12px] text-slate-500">Tienen el mismo teléfono o correo. Si son la misma persona, fusiónalos para no escribirles dos veces.</p>
          </Section>
        ) : null}
      </div>
      )}

      <footer className="flex flex-wrap gap-2 border-t border-slate-100 px-5 py-3">
        {c.leadId ? (
          <Link href={`/crm/interesados?lead=${encodeURIComponent(c.leadId)}`} className={btnClass("quiet", "sm", "!h-8")}>
            Abrir en Interesados <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2} />
          </Link>
        ) : null}
        {c.patientId && canPatients ? (
          <Link href={`/pacientes/${encodeURIComponent(c.patientId)}`} className={btnClass("quiet", "sm", "!h-8")}>
            Abrir ficha del paciente <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2} />
          </Link>
        ) : null}
      </footer>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{title}</p>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-slate-500">{label}</dt>
      <dd className="min-w-0 text-slate-800">{children}</dd>
    </>
  );
}
