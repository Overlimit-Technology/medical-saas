"use client";

/**
 * Detalle de una campaña, al costado (o crear una nueva). Tres pestañas como las de Interesados:
 * - Resultados: el embudo completo con cuánto pasa de un paso a otro, por canal y por publicación.
 * - Difundir: cada evento o promoción vigente se comparte por WhatsApp, se copia su enlace o se envía
 *   por correo (a mano o a una lista de Contactos), con sus secuencias; y la difusión por WhatsApp.
 * - Ajustes: nombre, objetivo, fechas, presupuesto, archivar.
 * Todo usa lo que ya existe (CampaignsService, envíos masivos, D-154 a D-159).
 */
import { DateField } from "@/presentation/ui/DateField";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { ArrowUpRight, Copy, Link2, Loader2, Mail, Megaphone } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { SidePanel } from "@/presentation/ui";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import MassSendDialog from "@/presentation/events/MassSendDialog";
import { eventUrl, promotionUrl, type MassStatus } from "@/presentation/events/types";
import { ChannelIcon } from "@/presentation/interesados/components/channels";
import { BUILTIN_LISTS, matchesContact, type ContactDTO, type ContactFilters } from "@/lib/crm/contacts";
import type { LeadChannel } from "@/domain/leads/entities/Lead";
import type { CampaignDto } from "@/server/campaigns/CampaignsService";
import WhatsAppCampaign from "../WhatsAppCampaign";
import Funnel from "./Funnel";
import { campaignStatus, dateRange, money, STATUS_LABEL, todayChile } from "./shared";

type Tab = "results" | "share" | "settings";
type Item = { id: string; title: string; kind: "event" | "promotion"; slug: string };
type ListOption = { id: string; label: string; ids: string[] };

const input = "h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-slate-900 outline-none transition focus:border-accent focus:ring-[3px] focus:ring-accent/20";

/** Fecha dentro de un formulario de FormData: el valor vive aquí y se envía en un campo oculto. */
function DateFormField({ name, defaultValue }: { name: string; defaultValue: string }) {
  const [value, setValue] = useState(defaultValue);
  return (
    <>
      <DateField value={value} onChange={setValue} />
      <input type="hidden" name={name} value={value} />
    </>
  );
}

export default function CampaignPanel({
  open,
  campaign,
  massStatus,
  clinicName,
  canManage,
  onClose,
}: {
  open: boolean;
  /** null = crear una nueva. */
  campaign: CampaignDto | null;
  massStatus: MassStatus | null;
  clinicName: string;
  canManage: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("results");
  useEffect(() => {
    if (open) setTab(campaign ? "results" : "settings");
  }, [open, campaign]);
  const status = campaign ? campaignStatus(campaign, todayChile()) : null;
  const tabs: Array<{ id: Tab; label: string }> = campaign
    ? [
        { id: "results", label: "Resultados" },
        ...(!campaign.archived ? [{ id: "share" as const, label: "Difundir" }] : []),
        ...(canManage ? [{ id: "settings" as const, label: "Ajustes" }] : []),
      ]
    : [];

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      width={640}
      title={campaign ? campaign.name : "Nueva campaña"}
      description={campaign ? `${status ? STATUS_LABEL[status] : ""}${campaign.startsOn || campaign.endsOn ? ` · ${dateRange(campaign.startsOn, campaign.endsOn)}` : ""}` : "Agrupa eventos y promociones para medir qué funcionó."}
    >
      {campaign && tabs.length > 1 ? (
        <div role="tablist" aria-label="Secciones de la campaña" className="-mt-1 mb-4 flex gap-5 border-b border-slate-200/80">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "relative -mb-px pb-2.5 text-[13.5px] font-medium outline-none transition-colors",
                tab === t.id ? "text-slate-900 after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-accent" : "text-slate-500 hover:text-slate-800",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      ) : null}

      <div key={`${campaign?.id ?? "nueva"}-${tab}`} className="zs-in">
        {campaign && tab === "results" ? <Results campaign={campaign} /> : null}
        {campaign && tab === "share" ? <Share campaign={campaign} massStatus={massStatus} clinicName={clinicName} /> : null}
        {(!campaign || tab === "settings") && canManage ? <Settings campaign={campaign} onDone={onClose} /> : null}
      </div>
    </SidePanel>
  );
}

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{title}</p>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Results({ campaign: c }: { campaign: CampaignDto }) {
  const s = c.stats;
  const maxSource = Math.max(1, ...c.bySource.map((b) => b.views));
  return (
    <>
      <Section title="Embudo">
        <Funnel
          detailed
          steps={[
            { key: "views", label: "Visitas", value: s.views, hint: `${s.visitors} visitantes distintos` },
            { key: "cta", label: "Clics en «Reservar»", value: s.ctaClicks },
            { key: "reg", label: "Inscritos", value: s.registrations },
            { key: "att", label: "Asistieron", value: s.attended },
            { key: "new", label: "Pacientes nuevos", value: s.newPatients },
          ]}
        />
      </Section>

      <div className="mb-6 grid grid-cols-3 gap-2">
        {[
          { label: "Visitantes distintos", value: s.visitors.toLocaleString("es-CL") },
          { label: "Correos enviados", value: s.emailsSent.toLocaleString("es-CL") },
          { label: "Costo por paciente nuevo", value: s.costPerNewPatient !== null ? money(s.costPerNewPatient) : c.budget ? "Sin pacientes aún" : "Sin presupuesto" },
        ].map((x, i) => (
          <div key={x.label} className="zs-pop-item rounded-2xl border border-slate-200/70 bg-white px-3 py-2.5" style={{ "--k": i } as CSSProperties}>
            <p className="text-[11.5px] text-slate-500">{x.label}</p>
            <p className="mt-0.5 font-display text-[16px] font-bold tabular-nums text-slate-900">{x.value}</p>
          </div>
        ))}
      </div>

      <Section title="Por canal">
        {c.bySource.length ? (
          <ul className="flex flex-col gap-2">
            {c.bySource.map((b, i) => (
              <li key={b.key} className="flex items-center gap-2.5 text-[13px]">
                <span className="flex w-36 shrink-0 items-center gap-1.5 text-slate-600">
                  {["whatsapp", "instagram", "facebook", "tiktok", "email"].includes(b.key) ? <ChannelIcon channel={b.key as LeadChannel} className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5 text-slate-400" />}
                  <span className="truncate">{b.label}</span>
                </span>
                <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <span className="zs-bar-grow absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${Math.max(3, (b.views / maxSource) * 100)}%`, animationDelay: `${i * 90}ms` }} />
                </span>
                <span className="w-32 shrink-0 text-right text-[12px] tabular-nums text-slate-500">
                  {b.views} visitas · {b.registrations} inscr.
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-slate-500">Todavía no hay visitas. Al compartir con «Difundir», cada canal queda medido.</p>
        )}
      </Section>

      <Section title="Publicaciones">
        {c.items.length ? (
          <ul className="overflow-hidden rounded-2xl border border-slate-200/70 bg-white">
            {c.items.map((it, i) => (
              <li key={it.id} className="zs-row-in flex items-center gap-3 border-t border-slate-100 px-3.5 py-2.5 first:border-t-0" style={{ "--k": i } as CSSProperties}>
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold", it.kind === "event" ? "bg-[#ede9fe] text-[#6d28d9]" : "bg-accent-mist text-accent-strong")}>
                  {it.kind === "event" ? "Evento" : "Promoción"}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-slate-900">{it.title}</span>
                <span className="shrink-0 text-[12px] tabular-nums text-slate-500">
                  {it.views} visitas{it.kind === "event" ? ` · ${it.registrations} inscr. · ${it.attended} asist.` : ` · ${it.ctaClicks} clics`} · {it.emailsSent} correos
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-slate-500">
            Sin eventos ni promociones todavía.{" "}
            <Link href="/eventos" className="font-medium text-accent-strong hover:underline">
              Súmalos desde Eventos y promociones
            </Link>
            .
          </p>
        )}
      </Section>
    </>
  );
}

function Share({ campaign: c, massStatus, clinicName }: { campaign: CampaignDto; massStatus: MassStatus | null; clinicName: string }) {
  const toast = useToast();
  const router = useRouter();
  const [lists, setLists] = useState<ListOption[] | null>(null);
  const [listId, setListId] = useState("");
  const [mail, setMail] = useState<{ item: Item; message: string } | null>(null);
  const [history, setHistory] = useState<Record<string, Array<{ id: string; sequenceId: string; subject: string; scheduledAt: string; status: string }>>>({});
  const items: Item[] = useMemo(
    () => [
      ...c.events.filter((e) => e.status === "SCHEDULED").map((e) => ({ id: e.id, title: e.title, kind: "event" as const, slug: e.slug })),
      ...c.promotions.filter((p) => !p.archived).map((p) => ({ id: p.id, title: p.title, kind: "promotion" as const, slug: p.slug })),
    ],
    [c],
  );

  // Listas de Contactos para enviar por correo: solo pacientes con consentimiento y correo.
  useEffect(() => {
    if (!massStatus?.canSend) return;
    let alive = true;
    fetch("/api/crm/contacts", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!alive || !d.ok) return;
        const now = new Date();
        const contacts = (d.contacts as ContactDTO[]).filter((x) => x.patientId && x.kind === "patient" && x.consent === true && x.email);
        const all: Array<{ id: string; name: string; filters: ContactFilters }> = [...BUILTIN_LISTS.filter((l) => l.id !== "todos"), ...((d.lists ?? []) as Array<{ id: string; name: string; filters: ContactFilters }>)];
        setLists(all.map((l) => ({ id: l.id, label: l.name, ids: contacts.filter((x) => matchesContact(x, l.filters, now)).map((x) => x.patientId!) })).filter((l) => l.ids.length > 0));
      })
      .catch(() => alive && setLists([]));
    return () => {
      alive = false;
    };
  }, [massStatus?.canSend]);

  const link = (it: Item) => (it.kind === "event" ? eventUrl(it.slug) : promotionUrl(it.slug));
  const invitation = (it: Item, ref: "whatsapp" | "email") => `${it.title} · ${clinicName}\nMás información: ${link(it)}?ref=${ref}`;
  const list = lists?.find((l) => l.id === listId) ?? null;

  const loadHistory = async (it: Item) => {
    const params = new URLSearchParams({ [it.kind === "event" ? "eventId" : "promotionId"]: it.id });
    const r = await fetch(`/api/mass-sends?${params}`, { cache: "no-store" });
    const d = await r.json().catch(() => null);
    if (r.ok && d?.items) setHistory((h) => ({ ...h, [it.id]: d.items.filter((x: { sequenceId: string | null }) => x.sequenceId) }));
  };

  const cancelSequence = async (it: Item, sequenceId: string) => {
    const r = await fetch(`/api/mass-sends?sequenceId=${encodeURIComponent(sequenceId)}`, { method: "DELETE" });
    const d = await r.json().catch(() => null);
    toast({ tone: r.ok ? "success" : "error", message: r.ok ? (d?.cancelled ? "Se cancelaron los próximos correos." : "Ya no quedaban correos por enviar.") : "No pudimos cancelar." });
    void loadHistory(it);
  };

  return (
    <>
      <Section title="Publicaciones">
        {items.length === 0 ? (
          <p className="text-[13px] text-slate-500">
            Esta campaña no tiene eventos ni promociones vigentes.{" "}
            <Link href="/eventos" className="font-medium text-accent-strong hover:underline">
              Súmalos desde Eventos y promociones
            </Link>
            .
          </p>
        ) : (
          <>
            {massStatus?.canSend ? (
              <label className="mb-3 flex flex-col gap-1 text-[12.5px] font-medium text-slate-600">
                Enviar por correo a
                <select value={listId} onChange={(e) => setListId(e.target.value)} className={input} disabled={lists === null}>
                  <option value="">{lists === null ? "Cargando listas…" : "Pacientes que elijas en el envío"}</option>
                  {lists?.map((l) => (
                    <option key={l.id} value={l.id}>
                      Lista «{l.label}» · {l.ids.length} {l.ids.length === 1 ? "paciente" : "pacientes"}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <ul className="flex flex-col gap-2">
              {items.map((it, i) => (
                <li key={it.id} className="zs-row-in rounded-2xl border border-slate-200/70 bg-white px-3.5 py-3" style={{ "--k": i } as CSSProperties}>
                  <div className="flex items-center gap-2">
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold", it.kind === "event" ? "bg-[#ede9fe] text-[#6d28d9]" : "bg-accent-mist text-accent-strong")}>
                      {it.kind === "event" ? "Evento" : "Promoción"}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-slate-900">{it.title}</span>
                    <a href={link(it)} target="_blank" rel="noopener noreferrer" aria-label={`Abrir la página de ${it.title}`} className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <a href={`https://wa.me/?text=${encodeURIComponent(invitation(it, "whatsapp"))}`} target="_blank" rel="noopener noreferrer" className={btnClass("quiet", "sm", "!h-8")}>
                      <ChannelIcon channel="whatsapp" className="h-3.5 w-3.5" /> Compartir
                    </a>
                    <button
                      type="button"
                      className={btnClass("quiet", "sm", "!h-8")}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(link(it));
                          toast({ tone: "success", message: "Enlace copiado." });
                        } catch {
                          toast({ tone: "error", message: "No se pudo copiar. Abre la página y copia su dirección." });
                        }
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" /> Copiar enlace
                    </button>
                    {massStatus?.canSend ? (
                      <button type="button" className={btnClass("quiet", "sm", "!h-8")} onClick={() => setMail({ item: it, message: invitation(it, "email") })}>
                        <Mail className="h-3.5 w-3.5" /> {list ? `Correo a «${list.label}»` : "Enviar por correo"}
                      </button>
                    ) : null}
                    {massStatus?.isAdmin ? (
                      <button type="button" className="h-8 rounded-full px-3 text-[12.5px] font-medium text-slate-500 hover:text-slate-900" onClick={() => void loadHistory(it)}>
                        Secuencias
                      </button>
                    ) : null}
                  </div>
                  {history[it.id] ? (
                    <ul className="zs-in mt-2.5 flex flex-col gap-1 border-t border-slate-100 pt-2.5 text-[12.5px]">
                      {history[it.id].length === 0 ? <li className="text-slate-500">Sin secuencias de correo para esta publicación.</li> : null}
                      {history[it.id].map((h) => (
                        <li key={h.id} className="flex flex-wrap items-center gap-x-2 text-slate-600">
                          <span className="min-w-0 flex-1 truncate">{h.subject}</span>
                          <span className="text-slate-400">{new Date(h.scheduledAt).toLocaleString("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                          <span className={cn("rounded-full px-1.5 py-px text-[11px] font-semibold", h.status === "CANCELLED" ? "bg-slate-100 text-slate-500" : h.status === "SENT" ? "bg-success-soft text-success" : "bg-[#fdf3e1] text-[#a14806]")}>
                            {h.status === "CANCELLED" ? "Cancelado" : h.status === "SENT" ? "Enviado" : "Pendiente"}
                          </span>
                          {h.status === "SENDING" ? (
                            <button type="button" className="text-[12px] font-medium text-danger hover:underline" onClick={() => void cancelSequence(it, h.sequenceId)}>
                              Cancelar los próximos
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>

      {massStatus?.canSend ? (
        <Section title="Difusión por WhatsApp">
          <WhatsAppCampaign campaignId={c.id} embedded />
        </Section>
      ) : null}

      {massStatus?.canSend && mail ? (
        <MassSendDialog
          target={mail.item.kind === "event" ? { kind: "event", item: { id: mail.item.id, title: mail.item.title } } : { kind: "promotion", item: { id: mail.item.id, title: mail.item.title } }}
          initialMessage={mail.message}
          clinicName={clinicName}
          status={massStatus}
          doctors={[]}
          preselect={list ? { ids: list.ids, label: list.label } : null}
          onClose={() => setMail(null)}
          onSent={() => {
            router.refresh();
            if (history[mail.item.id]) void loadHistory(mail.item);
          }}
        />
      ) : null}
    </>
  );
}

function Settings({ campaign, onDone }: { campaign: CampaignDto | null; onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const path = campaign ? `/api/campaigns/${encodeURIComponent(campaign.id)}` : "/api/campaigns";

  const save = async (body: Record<string, unknown>, message: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(path, { method: campaign ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar la campaña.");
      toast({ tone: "success", message });
      router.refresh();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la campaña.");
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const budget = String(f.get("budget") ?? "").trim();
    void save(
      {
        ...(campaign ? { action: "update" } : {}),
        name: String(f.get("name") ?? ""),
        goal: String(f.get("goal") ?? ""),
        startsOn: String(f.get("startsOn") ?? "") || null,
        endsOn: String(f.get("endsOn") ?? "") || null,
        budget: budget ? Number(budget) : null,
      },
      campaign ? "Campaña guardada." : "Campaña creada.",
    );
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-[12.5px] font-medium text-slate-600">
        Nombre
        <input name="name" required maxLength={100} defaultValue={campaign?.name} placeholder="Ej.: Invierno sin dolor" className={input} autoFocus={!campaign} />
      </label>
      <label className="flex flex-col gap-1 text-[12.5px] font-medium text-slate-600">
        Objetivo
        <input name="goal" maxLength={120} defaultValue={campaign?.goal} placeholder="Ej.: 20 pacientes nuevos de kinesiología" className={input} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-[12.5px] font-medium text-slate-600">
          Inicio
          <DateFormField name="startsOn" defaultValue={campaign?.startsOn ?? ""} />
        </label>
        <label className="flex flex-col gap-1 text-[12.5px] font-medium text-slate-600">
          Término
          <DateFormField name="endsOn" defaultValue={campaign?.endsOn ?? ""} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-[12.5px] font-medium text-slate-600">
        Presupuesto (pesos)
        <input name="budget" type="number" min={0} max={1000000000} defaultValue={campaign?.budget ?? ""} placeholder="Lo invertido, para el costo por paciente nuevo" className={input} />
      </label>
      {campaign && (campaign.events.length || campaign.promotions.length) ? (
        <p className="text-[12.5px] text-slate-500">
          {campaign.events.length + campaign.promotions.length} publicaciones en esta campaña. Se suman o quitan desde{" "}
          <Link href="/eventos" className="font-medium text-accent-strong hover:underline">
            Eventos y promociones
          </Link>
          .
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-[12.5px] text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="submit" disabled={busy} className={btnClass("primary", "sm", "!h-9")}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />}
          {campaign ? "Guardar cambios" : "Crear campaña"}
        </button>
        {campaign ? (
          <button type="button" disabled={busy} onClick={() => void save({ action: campaign.archived ? "unarchive" : "archive" }, campaign.archived ? "Campaña reactivada." : "Campaña archivada.")} className={btnClass("quiet", "sm", "!h-9")}>
            {campaign.archived ? "Reactivar" : "Archivar"}
          </button>
        ) : null}
      </div>
    </form>
  );
}

