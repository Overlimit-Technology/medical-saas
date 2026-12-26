"use client";

import OpenFromLink from "@/presentation/shell/OpenFromLink";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { CalendarHeart, LayoutTemplate, Plus, Tag } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { refreshShell } from "@/presentation/shell/useShell";
import { Card, EmptyState, Notice, PageHead, Segmented, SkeletonRows, View, btnClass } from "@/presentation/ui/zs";
import EventCard from "./EventCard";
import EventDetail from "./EventDetail";
import EventWizard from "./EventWizard";
import PromotionCard from "./PromotionCard";
import PromotionWizard from "./PromotionWizard";
import ShareDialog from "./ShareDialog";
import { eventUrl, promotionUrl, type EventItem, type EventOptions, type MassStatus, type PromotionItem, type Shareable } from "./types";

type Scope = "upcoming" | "past" | "promos";

/**
 * Eventos y promociones de la clínica, al estilo de Discord: cada uno con su página pública, un
 * mensaje listo para compartir y, si la sede lo activa, el envío por correo a pacientes.
 */
export default function EventsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();
  const [scope, setScope] = useState<Scope>(params.get("vista") === "promociones" ? "promos" : "upcoming");
  const [items, setItems] = useState<EventItem[] | null>(null);
  const [promos, setPromos] = useState<PromotionItem[] | null>(null);
  const [upcomingCount, setUpcomingCount] = useState(0);
  const [options, setOptions] = useState<EventOptions>({ boxes: [], hosts: [], campaigns: [] });
  const [clinic, setClinic] = useState({ name: "", address: null as string | null });
  const [me, setMe] = useState({ id: "", role: "" });
  const [canCreate, setCanCreate] = useState(false);
  const [mass, setMass] = useState<MassStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wizard, setWizard] = useState<{ open: boolean; initial: EventItem | null }>({ open: false, initial: null });
  const [promoWizard, setPromoWizard] = useState<{ open: boolean; initial: PromotionItem | null }>({ open: false, initial: null });
  const [share, setShare] = useState<{ target: Shareable | null; celebrate: boolean }>({ target: null, celebrate: false });
  const [detailId, setDetailId] = useState<string | null>(params.get("evento"));
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/events?scope=${scope === "past" ? "past" : "upcoming"}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudieron cargar los eventos.");
      setItems(json.items);
      setUpcomingCount(json.upcomingCount);
      setOptions(json.options);
      setClinic(json.clinic);
      setMe(json.me);
      setCanCreate(json.can.create);
      setError(null);
      setNow(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar los eventos.");
    }
  }, [scope]);

  const loadPromos = useCallback(async () => {
    try {
      const res = await fetch("/api/promotions", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudieron cargar las promociones.");
      setPromos(json.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar las promociones.");
    }
  }, []);

  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);

  useEffect(() => {
    void loadPromos();
    fetch("/api/clinic-settings/mass-messaging", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => j.ok && setMass(j as MassStatus))
      .catch(() => undefined);
  }, [loadPromos]);

  // "En curso" y "mañana a las…" se mantienen al día aunque la pantalla quede abierta.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const doctors = useMemo(() => options.hosts.filter((h) => h.role === "Profesional").map((h) => ({ id: h.id, name: h.name })), [options.hosts]);
  const activePromos = (promos ?? []).filter((p) => !p.archived && !p.expired).length;

  const openDetail = (id: string | null) => {
    setDetailId(id);
    router.replace(id ? `/eventos?evento=${id}` : "/eventos", { scroll: false });
  };

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast({ tone: "success", message: "Enlace copiado." });
    } catch {
      toast({ tone: "error", message: "No se pudo copiar el enlace." });
    }
  };

  const cancelEvent = async (e: EventItem) => {
    const ok = await confirm({
      title: `¿Cancelar «${e.title}»?`,
      message:
        e.taken > 0
          ? `Hay ${e.taken} ${e.taken === 1 ? "persona inscrita" : "personas inscritas"} en la próxima fecha. Avísales: el evento deja de recibir inscripciones y se libera la agenda.`
          : "El evento deja de recibir inscripciones y se libera la agenda.",
      confirmLabel: "Cancelar evento",
      cancelLabel: "Volver",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/events/${e.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel" }) });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo cancelar.");
      toast({ tone: "success", message: "Evento cancelado." });
      openDetail(null);
      void load();
      refreshShell();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo cancelar." });
    }
  };

  const toggleArchive = async (p: PromotionItem) => {
    try {
      const res = await fetch(`/api/promotions/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: p.archived ? "unarchive" : "archive" }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo guardar.");
      toast({ tone: "success", message: p.archived ? "Promoción de vuelta en la lista." : "Promoción archivada: su página dice que terminó." });
      void loadPromos();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo guardar." });
    }
  };

  const createEvent = () => setWizard({ open: true, initial: null });
  const createPromo = () => setPromoWizard({ open: true, initial: null });

  return (
    <View label="Eventos">
      <PageHead
        tag="Eventos"
        title="Lo que viene en"
        accent="tu clínica"
        lead="Terapias grupales, charlas, talleres y promociones. Cada uno tiene su enlace para compartir con tus pacientes."
        actions={
          canCreate ? (
            <div className="flex flex-wrap gap-2">
              {/* F-048: páginas armadas con el editor de bloques. */}
              <Link href="/eventos/paginas" className={btnClass("quiet")}>
                <LayoutTemplate className="h-5 w-5" /> Páginas
              </Link>
              <OpenFromLink onOpen={createEvent} />
              <button type="button" onClick={createEvent} className={btnClass("primary")}>
                <Plus className="h-5 w-5" /> Crear evento
              </button>
              <button type="button" onClick={createPromo} className={btnClass("quiet")}>
                <Tag className="h-5 w-5" /> Crear promoción
              </button>
            </div>
          ) : null
        }
      />

      <Segmented<Scope>
        label="Qué ver"
        value={scope}
        onChange={setScope}
        items={[
          { id: "upcoming", label: "Próximos", count: upcomingCount },
          { id: "past", label: "Pasados y cancelados" },
          { id: "promos", label: "Promociones", count: activePromos },
        ]}
      />

      {error ? <Notice tone="err">{error}</Notice> : null}

      {scope !== "promos" ? (
        <>
          {!items && !error ? (
            <Card>
              <SkeletonRows rows={4} />
            </Card>
          ) : null}

          {items && items.length === 0 ? (
            <Card>
              <EmptyState
                title={scope === "upcoming" ? "Todavía no hay eventos" : "Nada por aquí"}
                action={
                  scope === "upcoming" && canCreate ? (
                    <button type="button" onClick={createEvent} className={btnClass("primary", "sm", "mt-2")}>
                      <CalendarHeart className="h-4 w-4" /> Crear el primero
                    </button>
                  ) : null
                }
              >
                {scope === "upcoming"
                  ? "Una terapia grupal, una charla o una jornada: créala y comparte el enlace para que tus pacientes se inscriban."
                  : "Los eventos que terminan o se cancelan quedan aquí."}
              </EmptyState>
            </Card>
          ) : null}

          {items && items.length > 0 ? (
            <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">
              {items.map((e) => (
                <EventCard
                  key={e.id}
                  event={e}
                  now={now}
                  onOpen={() => openDetail(e.id)}
                  onShare={() => setShare({ target: { kind: "event", item: e }, celebrate: false })}
                  onEdit={() => setWizard({ open: true, initial: e })}
                  onCancel={() => void cancelEvent(e)}
                  onCopyLink={() => void copyLink(eventUrl(e.slug))}
                />
              ))}
            </div>
          ) : null}
        </>
      ) : (
        <>
          {!promos && !error ? (
            <Card>
              <SkeletonRows rows={3} />
            </Card>
          ) : null}
          {promos && promos.length === 0 ? (
            <Card>
              <EmptyState
                title="Todavía no hay promociones"
                action={
                  canCreate ? (
                    <button type="button" onClick={createPromo} className={btnClass("primary", "sm", "mt-2")}>
                      <Tag className="h-4 w-4" /> Crear la primera
                    </button>
                  ) : null
                }
              >
                Un descuento, un pack o un precio especial: su página tiene el botón para reservar hora.
              </EmptyState>
            </Card>
          ) : null}
          {promos && promos.length > 0 ? (
            <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">
              {promos.map((p) => (
                <PromotionCard
                  key={p.id}
                  promotion={p}
                  onShare={() => setShare({ target: { kind: "promotion", item: p }, celebrate: false })}
                  onEdit={() => setPromoWizard({ open: true, initial: p })}
                  onArchive={() => void toggleArchive(p)}
                  onCopyLink={() => void copyLink(promotionUrl(p.slug))}
                />
              ))}
            </div>
          ) : null}
        </>
      )}

      <EventWizard
        open={wizard.open}
        initial={wizard.initial}
        options={options}
        me={me}
        clinicName={clinic.name}
        onClose={() => setWizard({ open: false, initial: null })}
        onSaved={(item, created) => {
          setWizard({ open: false, initial: null });
          if (created) setShare({ target: { kind: "event", item }, celebrate: true });
          else toast({ tone: "success", message: "Cambios guardados." });
          if (scope !== "upcoming" && created) setScope("upcoming");
          else void load();
          refreshShell();
        }}
      />

      <PromotionWizard
        open={promoWizard.open}
        initial={promoWizard.initial}
        onClose={() => setPromoWizard({ open: false, initial: null })}
        onSaved={(item, created) => {
          setPromoWizard({ open: false, initial: null });
          if (created) setShare({ target: { kind: "promotion", item }, celebrate: true });
          else toast({ tone: "success", message: "Cambios guardados." });
          setScope("promos");
          void loadPromos();
        }}
      />

      <ShareDialog
        target={share.target}
        celebrate={share.celebrate}
        clinicName={clinic.name}
        massStatus={mass}
        doctors={doctors}
        onClose={() => setShare({ target: null, celebrate: false })}
      />

      <EventDetail
        eventId={detailId}
        clinicName={clinic.name}
        onClose={() => openDetail(null)}
        onEdit={(e) => {
          openDetail(null);
          setWizard({ open: true, initial: e });
        }}
        onShare={(e) => setShare({ target: { kind: "event", item: e }, celebrate: false })}
        onCancel={(e) => void cancelEvent(e)}
        onChanged={() => void load()}
      />
    </View>
  );
}
