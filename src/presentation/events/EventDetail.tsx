"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Building2, CalendarDays, Check, Clock, Copy, ExternalLink, Loader2, MapPin, Pencil, Phone, Repeat, Share2, UserRound, Users, X, XCircle } from "lucide-react";
import { capitalize, longDateLabel, timeRangeLabel } from "@/lib/events/format";
import Select from "@/presentation/common/Select";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import Modal from "./Modal";
import { eventUrl, type EventItem, type Registration, type RegistrationStatus } from "./types";

type Detail = { item: EventItem; occurrences: { startAt: string; endAt: string; past: boolean }[]; registrations: Registration[] };

const STATUS_LABEL: Record<RegistrationStatus, string> = {
  REGISTERED: "Inscrito",
  WAITLIST: "En espera",
  CANCELLED: "Canceló",
  ATTENDED: "Asistió",
  NO_SHOW: "No vino",
};
const STATUS_TONE: Record<RegistrationStatus, string> = {
  REGISTERED: "bg-accent-mist text-accent-strong",
  WAITLIST: "bg-amber-100 text-amber-800",
  CANCELLED: "bg-slate-100 text-slate-500",
  ATTENDED: "bg-emerald-100 text-emerald-800",
  NO_SHOW: "bg-rose-100 text-rose-700",
};

/** Enlaces clicables dentro de la descripción. */
function Linkified({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-accent-strong underline underline-offset-2">
            {part}
          </a>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

/**
 * Detalle de un evento, como el de Discord: "Información del evento" y la pestaña de inscritos
 * (en Discord, "Interesados"), con su estado por fecha y la lista de espera.
 */
export default function EventDetail({
  eventId,
  clinicName,
  onClose,
  onEdit,
  onShare,
  onCancel,
  onChanged,
}: {
  eventId: string | null;
  clinicName: string;
  onClose: () => void;
  onEdit: (e: EventItem) => void;
  onShare: (e: EventItem) => void;
  onCancel: (e: EventItem) => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"info" | "people">("info");
  const [occurrence, setOccurrence] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();
  const confirm = useConfirm();

  const load = useCallback(async () => {
    if (!eventId) return;
    try {
      const res = await fetch(`/api/events/${eventId}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo cargar el evento.");
      setData(json as Detail);
      setError(null);
      setOccurrence((current) => {
        const occ = (json as Detail).occurrences;
        if (current && occ.some((o) => o.startAt === current)) return current;
        return (occ.find((o) => !o.past) ?? occ[occ.length - 1])?.startAt ?? "";
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el evento.");
    }
  }, [eventId]);

  useEffect(() => {
    setData(null);
    setTab("info");
    setOccurrence("");
    if (eventId) void load();
  }, [eventId, load]);

  const regs = useMemo(() => (data?.registrations ?? []).filter((r) => r.occurrenceAt === occurrence), [data, occurrence]);
  const going = regs.filter((r) => r.status === "REGISTERED" || r.status === "ATTENDED" || r.status === "NO_SHOW");
  const waiting = regs.filter((r) => r.status === "WAITLIST");
  const cancelled = regs.filter((r) => r.status === "CANCELLED");
  const selected = data?.occurrences.find((o) => o.startAt === occurrence) ?? null;
  const started = selected ? new Date(selected.startAt) <= new Date() : false;

  const setStatus = async (r: Registration, status: RegistrationStatus) => {
    if (status === "CANCELLED") {
      const ok = await confirm({
        title: `¿Cancelar la inscripción de ${r.firstName}?`,
        message: "Su cupo queda libre. Si hay lista de espera, entra la primera persona.",
        confirmLabel: "Cancelar inscripción",
        cancelLabel: "Volver",
        tone: "danger",
      });
      if (!ok) return;
    }
    setBusy(r.id);
    try {
      const res = await fetch(`/api/events/${eventId}/registrations/${r.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo actualizar.");
      if (json.promotedName) toast({ tone: "success", message: `Se liberó un cupo: ${json.promotedName} pasó de la lista de espera.` });
      await load();
      onChanged();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo actualizar." });
    } finally {
      setBusy(null);
    }
  };

  const item = data?.item;
  const url = item ? eventUrl(item.slug) : "";

  const Row = ({ r }: { r: Registration }) => (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl bg-white/70 px-3.5 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-slate-900">
          {r.firstName} {r.lastName}
          <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", STATUS_TONE[r.status])}>{STATUS_LABEL[r.status]}</span>
          {r.patientId ? (
            <Link href={`/pacientes/${r.patientId}`} className="rounded-full bg-slate-900/[0.06] px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-900/10">Paciente</Link>
          ) : r.leadId ? (
            <Link href="/crm/interesados" className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-700 hover:bg-violet-200">Nuevo · Interesado</Link>
          ) : null}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[12.5px] text-slate-500">
          <span>{r.run}</span>
          {r.phone ? (
            <a href={`tel:${r.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 hover:text-slate-900"><Phone className="h-3 w-3" />{r.phone}</a>
          ) : null}
          {r.email ? <span className="truncate">{r.email}</span> : null}
          {r.source ? <span>vía {r.source}</span> : null}
        </p>
      </div>
      {item?.can.registrations ? (
        <div className="flex shrink-0 items-center gap-1.5">
          {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : null}
          {r.status === "WAITLIST" ? (
            <button type="button" disabled={busy === r.id} onClick={() => void setStatus(r, "REGISTERED")} className={btnClass("ghost", "sm", "h-8 px-3 text-[12.5px]")}>
              Darle un cupo
            </button>
          ) : null}
          {started && (r.status === "REGISTERED" || r.status === "NO_SHOW") ? (
            <button type="button" disabled={busy === r.id} onClick={() => void setStatus(r, "ATTENDED")} className={btnClass("ghost", "sm", "h-8 px-3 text-[12.5px]")}>
              <Check className="h-3.5 w-3.5" /> Asistió
            </button>
          ) : null}
          {started && (r.status === "REGISTERED" || r.status === "ATTENDED") ? (
            <button type="button" disabled={busy === r.id} onClick={() => void setStatus(r, "NO_SHOW")} className={btnClass("quiet", "sm", "h-8 px-3 text-[12.5px]")}>
              No vino
            </button>
          ) : null}
          {!started && (r.status === "REGISTERED" || r.status === "WAITLIST") ? (
            <button
              type="button"
              disabled={busy === r.id}
              onClick={() => void setStatus(r, "CANCELLED")}
              className="grid h-8 w-8 place-items-center rounded-full text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
              aria-label={`Cancelar la inscripción de ${r.firstName}`}
              title="Cancelar inscripción"
            >
              <XCircle className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );

  return (
    <Modal open={Boolean(eventId)} onClose={onClose} label={item ? item.title : "Evento"} width={640}>
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 z-10 grid h-9 w-9 place-items-center rounded-full bg-white/80 text-slate-600 shadow-sm transition hover:bg-white hover:text-slate-900"
          aria-label="Cerrar"
        >
          <X className="h-5 w-5" />
        </button>

        {!data && !error ? (
          <div className="flex items-center justify-center gap-2 py-24 text-[14px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Cargando evento…</div>
        ) : null}
        {error ? <p className="m-6 rounded-2xl bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{error}</p> : null}

        {item && data ? (
          <>
            {item.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.coverUrl} alt="" className="aspect-[5/2] w-full object-cover" />
            ) : null}
            <div className={cn("px-6 pb-2 max-sm:px-5", item.coverUrl ? "pt-5" : "pt-7")}>
              <div role="tablist" aria-label="Secciones del evento" className="flex gap-5 border-b border-slate-900/[0.08]">
                {[
                  { id: "info" as const, label: "Información del evento" },
                  { id: "people" as const, label: `Inscritos (${item.taken})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => setTab(t.id)}
                    className={cn(
                      "-mb-px border-b-2 pb-2.5 text-[14px] font-semibold transition-colors",
                      tab === t.id ? "border-accent text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {tab === "info" ? (
              <div className="px-6 pb-6 pt-4 max-sm:px-5">
                <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-accent-strong">
                  <CalendarDays className="h-4 w-4" />
                  {item.status === "CANCELLED"
                    ? "Evento cancelado"
                    : item.next
                      ? `${capitalize(longDateLabel(new Date(item.next.startAt)))} · ${timeRangeLabel(new Date(item.next.startAt), new Date(item.next.endAt))}`
                      : "Ya terminó"}
                </p>
                <h2 className="mt-2 font-display text-[24px] font-bold leading-tight tracking-[-0.5px] text-slate-900">{item.title}</h2>
                <ul className="mt-3 space-y-1.5 text-[13.5px] text-slate-600">
                  {item.frequency !== "NONE" ? <li className="flex items-center gap-2"><Repeat className="h-4 w-4 text-slate-400" />{item.frequencyLabel}</li> : null}
                  <li className="flex items-center gap-2">
                    {item.location === "CLINIC" ? <Building2 className="h-4 w-4 text-slate-400" /> : <MapPin className="h-4 w-4 text-slate-400" />}
                    {item.location === "CLINIC" ? [item.boxName, clinicName].filter(Boolean).join(" · ") : <Linkified text={item.locationLabel} />}
                  </li>
                  {item.hostName ? <li className="flex items-center gap-2"><UserRound className="h-4 w-4 text-slate-400" />A cargo: {item.hostName}</li> : null}
                  <li className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-slate-400" />
                    {item.capacity
                      ? `${item.taken} ${item.taken === 1 ? "inscrito" : "inscritos"} de ${item.capacity} ${item.capacity === 1 ? "cupo" : "cupos"}`
                      : `${item.taken} ${item.taken === 1 ? "inscrito" : "inscritos"} · sin límite de cupos`}
                    {item.waitlist ? ` · ${item.waitlist} en espera` : ""}
                  </li>
                  <li className="flex items-center gap-2"><Clock className="h-4 w-4 text-slate-400" />Creado por {item.createdByName}</li>
                </ul>
                {item.description ? (
                  <p className="mt-4 whitespace-pre-line text-[14px] leading-relaxed text-slate-700"><Linkified text={item.description} /></p>
                ) : null}

                <div className="mt-5 flex items-center gap-2 rounded-2xl border border-white/80 bg-white/70 p-1.5 pl-4">
                  <span className="min-w-0 flex-1 truncate text-[13px] text-slate-600">{url}</span>
                  <a href={url} target="_blank" rel="noopener noreferrer" className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-900/[0.06] hover:text-slate-900" aria-label="Abrir la página de inscripción">
                    <ExternalLink className="h-4 w-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(url).then(() => toast({ tone: "success", message: "Enlace copiado." }));
                    }}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-900/[0.06] hover:text-slate-900"
                    aria-label="Copiar enlace"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>

                {item.status === "SCHEDULED" ? (
                  <div className="mt-5 flex flex-wrap gap-2">
                    <button type="button" onClick={() => onShare(item)} className={btnClass("primary", "sm")}>
                      <Share2 className="h-4 w-4" /> Compartir
                    </button>
                    {item.can.manage ? (
                      <>
                        <button type="button" onClick={() => onEdit(item)} className={btnClass("quiet", "sm")}>
                          <Pencil className="h-4 w-4" /> Editar
                        </button>
                        <button type="button" onClick={() => onCancel(item)} className={btnClass("danger", "sm")}>
                          <XCircle className="h-4 w-4" /> Cancelar evento
                        </button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="px-6 pb-6 pt-4 max-sm:px-5">
                {data.occurrences.length > 1 ? (
                  <div className="mb-4 max-w-sm">
                    <Select
                      value={occurrence}
                      onChange={setOccurrence}
                      ariaLabel="Fecha del evento"
                      options={data.occurrences.map((o) => ({
                        value: o.startAt,
                        label: `${capitalize(longDateLabel(new Date(o.startAt)))}, ${timeRangeLabel(new Date(o.startAt), new Date(o.endAt))}`,
                        hint: o.past ? "Pasó" : undefined,
                      }))}
                    />
                  </div>
                ) : null}

                {going.length + waiting.length + cancelled.length === 0 ? (
                  <div className="rounded-2xl bg-white/60 px-5 py-8 text-center">
                    <p className="font-display text-[16px] font-bold text-slate-900">Todavía no hay inscritos</p>
                    <p className="mt-1 text-[13.5px] text-slate-600">Comparte el enlace para que tus pacientes se inscriban.</p>
                    {item.status === "SCHEDULED" ? (
                      <button type="button" onClick={() => onShare(item)} className={btnClass("primary", "sm", "mt-4")}>
                        <Share2 className="h-4 w-4" /> Compartir
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-5">
                    {going.length ? (
                      <section>
                        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                          Inscritos · {going.length}{item.capacity ? ` de ${item.capacity}` : ""}
                        </h3>
                        <ul className="space-y-1.5">{going.map((r) => <Row key={r.id} r={r} />)}</ul>
                      </section>
                    ) : null}
                    {waiting.length ? (
                      <section>
                        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-amber-700">Lista de espera · {waiting.length}</h3>
                        <ul className="space-y-1.5">{waiting.map((r) => <Row key={r.id} r={r} />)}</ul>
                      </section>
                    ) : null}
                    {cancelled.length ? (
                      <section>
                        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">Cancelaron · {cancelled.length}</h3>
                        <ul className="space-y-1.5 opacity-75">{cancelled.map((r) => <Row key={r.id} r={r} />)}</ul>
                      </section>
                    ) : null}
                  </div>
                )}
              </div>
            )}
          </>
        ) : null}
      </div>
    </Modal>
  );
}
