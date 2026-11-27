"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarHeart, Plus } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { refreshShell } from "@/presentation/shell/useShell";
import { Card, EmptyState, Notice, PageHead, Segmented, SkeletonRows, View, btnClass } from "@/presentation/ui/zs";
import EventCard from "./EventCard";
import EventDetail from "./EventDetail";
import EventWizard from "./EventWizard";
import ShareDialog from "./ShareDialog";
import { eventUrl, type EventItem, type EventOptions } from "./types";

type Scope = "upcoming" | "past";

/**
 * Eventos de la clínica, al estilo de Discord: terapias grupales, charlas, talleres o jornadas,
 * cada uno con su link de inscripción y la lista de inscritos por fecha.
 */
export default function EventsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();
  const [scope, setScope] = useState<Scope>("upcoming");
  const [items, setItems] = useState<EventItem[] | null>(null);
  const [upcomingCount, setUpcomingCount] = useState(0);
  const [options, setOptions] = useState<EventOptions>({ boxes: [], hosts: [] });
  const [clinic, setClinic] = useState({ name: "", address: null as string | null });
  const [me, setMe] = useState({ id: "", role: "" });
  const [canCreate, setCanCreate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wizard, setWizard] = useState<{ open: boolean; initial: EventItem | null }>({ open: false, initial: null });
  const [share, setShare] = useState<{ event: EventItem | null; celebrate: boolean }>({ event: null, celebrate: false });
  const [detailId, setDetailId] = useState<string | null>(params.get("evento"));
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/events?scope=${scope}`, { cache: "no-store" });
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

  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);

  // "En curso" y "mañana a las…" se mantienen al día aunque la pantalla quede abierta.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const openDetail = (id: string | null) => {
    setDetailId(id);
    const url = id ? `/eventos?evento=${id}` : "/eventos";
    router.replace(url, { scroll: false });
  };

  const copyLink = async (e: EventItem) => {
    try {
      await navigator.clipboard.writeText(eventUrl(e.slug));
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

  const create = () => setWizard({ open: true, initial: null });

  return (
    <View label="Eventos">
      <PageHead
        tag="Eventos"
        title="Lo que viene en"
        accent="tu clínica"
        lead="Terapias grupales, charlas, talleres y jornadas. Cada evento tiene su link para que tus pacientes se inscriban."
        actions={
          canCreate ? (
            <button type="button" onClick={create} className={btnClass("primary")}>
              <Plus className="h-5 w-5" /> Crear evento
            </button>
          ) : null
        }
      />

      <Segmented<Scope>
        label="Qué eventos ver"
        value={scope}
        onChange={setScope}
        items={[
          { id: "upcoming", label: "Próximos", count: upcomingCount },
          { id: "past", label: "Pasados y cancelados" },
        ]}
      />

      {error ? <Notice tone="err">{error}</Notice> : null}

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
                <button type="button" onClick={create} className={btnClass("primary", "sm", "mt-2")}>
                  <CalendarHeart className="h-4 w-4" /> Crear el primero
                </button>
              ) : null
            }
          >
            {scope === "upcoming"
              ? "Una terapia grupal, una charla o una jornada: créala y comparte el link para que tus pacientes se inscriban."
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
              onShare={() => setShare({ event: e, celebrate: false })}
              onEdit={() => setWizard({ open: true, initial: e })}
              onCancel={() => void cancelEvent(e)}
              onCopyLink={() => void copyLink(e)}
            />
          ))}
        </div>
      ) : null}

      <EventWizard
        open={wizard.open}
        initial={wizard.initial}
        options={options}
        me={me}
        clinicName={clinic.name}
        onClose={() => setWizard({ open: false, initial: null })}
        onSaved={(item, created) => {
          setWizard({ open: false, initial: null });
          if (created) setShare({ event: item, celebrate: true });
          else toast({ tone: "success", message: "Cambios guardados." });
          if (scope !== "upcoming" && created) setScope("upcoming");
          else void load();
          refreshShell();
        }}
      />

      <ShareDialog event={share.event} celebrate={share.celebrate} clinicName={clinic.name} onClose={() => setShare({ event: null, celebrate: false })} />

      <EventDetail
        eventId={detailId}
        clinicName={clinic.name}
        onClose={() => openDetail(null)}
        onEdit={(e) => {
          openDetail(null);
          setWizard({ open: true, initial: e });
        }}
        onShare={(e) => setShare({ event: e, celebrate: false })}
        onCancel={(e) => void cancelEvent(e)}
        onChanged={() => void load()}
      />
    </View>
  );
}
