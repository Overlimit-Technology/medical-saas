"use client";

import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck, FilePenLine, Mic, Search, Stethoscope, UserPlus } from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Input,
  List,
  ListRow,
  SidePanel,
  Skeleton,
  useToast,
} from "@/presentation/ui";
import { chileShortDate, chileTime } from "@/presentation/shell/format";
import { refreshShell } from "@/presentation/shell/useShell";
import type { AtencionesData } from "@/server/atenciones/AtencionesService";

type Appt = AtencionesData["today"][number];

function stateOf(a: Appt, now: Date): { label: string; tone: "neutral" | "accent" | "success" | "warning" | "danger" } {
  if (a.status === "COMPLETED") return { label: "Atendido", tone: "success" };
  if (a.status === "NO_SHOW") return { label: "No vino", tone: "warning" };
  if (a.arrived) return { label: "En sala de espera", tone: "accent" };
  if (new Date(a.startAt) < now) return { label: "Atrasado", tone: "warning" };
  return { label: "Por llegar", tone: "neutral" };
}

const attendUrl = (id: string, dictar = false) => `/atenciones/${id}${dictar ? "?dictar=1" : ""}`;

/**
 * Atenciones del Profesional (rediseño, sesión 6): el próximo paciente a un clic (Atender o Dictar),
 * las atenciones sin cerrar bien visibles y los pacientes de hoy con su estado.
 */
export default function Atenciones() {
  const [data, setData] = useState<AtencionesData | null>(null);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [walkIn, setWalkIn] = useState(false);

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      const res = await fetch("/api/atenciones", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setData(json.data);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (status === "error") {
    return (
      <Card className="mx-auto max-w-3xl">
        <ErrorState title="No pudimos cargar tus atenciones" onRetry={() => void load()} />
      </Card>
    );
  }

  const now = data ? new Date(data.now) : new Date();
  const next = data?.next ?? null;
  // QA sesión 10: citas de hoy cuya hora ya pasó y siguen sin atender (no decir "no te quedan pacientes").
  const late = (data?.today ?? []).filter((a) => a.status === "SCHEDULED" || a.status === "CONFIRMED").length;
  const seen = data?.today.filter((a) => a.status === "COMPLETED").length ?? 0;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[40px] font-bold leading-[1.12] tracking-[-1.5px] text-ink max-sm:text-[30px] max-sm:tracking-[-1px]">Atenciones</h1>
          <p className="mt-3 max-w-[640px] font-display text-[17px] font-medium leading-relaxed text-slate-600 max-sm:text-[15.5px]">
            {data ? `Hoy: ${seen} de ${data.today.filter((a) => a.status !== "NO_SHOW").length} atendidos.` : ""} Atiende, dicta y cierra la ficha de cada paciente.
          </p>
        </div>
        <Button variant="secondary" icon={UserPlus} onClick={() => setWalkIn(true)}>Atención sin cita</Button>
      </header>

      {status === "loading" || !data ? (
        <>
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </>
      ) : (
        <>
          {/* Próximo paciente: lo más importante, a un clic */}
          {next ? (
            <Card className="animate-rise border-accent/40 bg-accent-soft/40">
              <div className="flex flex-wrap items-center gap-4">
                <Avatar name={next.patientName} size={56} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-accent-strong">Próximo paciente · {chileTime(next.startAt)}</p>
                  <p className="truncate font-display text-2xl font-bold text-ink">{next.patientName}</p>
                  <p className="text-sm text-ink-2">
                    {next.boxName} · <Badge tone={stateOf(next, now).tone}>{stateOf(next, now).label}</Badge>
                  </p>
                </div>
                <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                  <Button size="lg" icon={Stethoscope} onClick={() => window.location.assign(attendUrl(next.id))}>Atender</Button>
                  <Button size="lg" variant="secondary" icon={Mic} onClick={() => window.location.assign(attendUrl(next.id, true))}>Atender y dictar</Button>
                </div>
              </div>
            </Card>
          ) : (
            <Card>
              <EmptyState
                compact
                icon={ClipboardCheck}
                title={late ? `Tienes ${late} ${late === 1 ? "paciente atrasado" : "pacientes atrasados"} sin atender` : data.today.length ? "No te quedan pacientes por atender hoy" : "No tienes pacientes agendados hoy"}
                description={late ? "Atiéndelos desde la lista de abajo, o pídele a recepción que los marque como «No vino»." : data.open.length ? "Aprovecha de cerrar las fichas pendientes de abajo." : "Cuando la secretaria te agende, aparecen aquí."}
              />
            </Card>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Fichas sin cerrar: bien visibles */}
            <Card padded={false} className={data.open.length ? "overflow-hidden border-danger/40" : "overflow-hidden"}>
              <div className="flex items-start justify-between gap-3 px-5 pt-5">
                <CardHeader title="Fichas sin cerrar" description="Atenciones que empezaste y no terminaste (últimos 30 días)." />
                {data.open.length ? <Badge tone="danger">{data.open.length}</Badge> : null}
              </div>
              {data.open.length === 0 ? (
                <EmptyState compact icon={ClipboardCheck} title="Todo al día" description="No tienes fichas pendientes." />
              ) : (
                <List className="mt-3 rounded-none border-x-0 border-b-0 shadow-none">
                  {data.open.map((v, i) => (
                    <ListRow
                      key={v.id}
                      index={i}
                      leading={<FilePenLine className="h-5 w-5 shrink-0 text-danger" aria-hidden />}
                      title={v.patientName}
                      meta={`Empezada ${chileShortDate(v.startedAt)} · ${chileTime(v.startedAt)}${v.appointmentId ? "" : " · sin cita"}`}
                      trailing={
                        v.appointmentId ? (
                          <Button size="sm" variant="soft" onClick={() => window.location.assign(attendUrl(v.appointmentId!))}>Continuar</Button>
                        ) : (
                          <span className="text-xs text-ink-3">Sin cita</span>
                        )
                      }
                    />
                  ))}
                </List>
              )}
            </Card>

            {/* Pacientes de hoy */}
            <Card padded={false} className="overflow-hidden">
              <div className="px-5 pt-5">
                <CardHeader title="Tus pacientes de hoy" />
              </div>
              {data.today.length === 0 ? (
                <EmptyState compact title="Sin pacientes hoy" />
              ) : (
                <List className="mt-3 rounded-none border-x-0 border-b-0 shadow-none">
                  {data.today.map((a, i) => {
                    const st = stateOf(a, now);
                    const canAttend = a.status === "SCHEDULED" || a.status === "CONFIRMED" || a.status === "COMPLETED";
                    return (
                      <ListRow
                        key={a.id}
                        index={i}
                        leading={<span className="w-12 shrink-0 font-display text-sm font-bold tabular-nums text-ink">{chileTime(a.startAt)}</span>}
                        title={a.patientName}
                        meta={<Badge tone={st.tone}>{st.label}</Badge>}
                        trailing={
                          canAttend ? (
                            <Button size="sm" variant={a.status === "COMPLETED" ? "ghost" : "soft"} onClick={() => window.location.assign(a.status === "COMPLETED" ? `/pacientes/${a.patientId}?tab=clinica` : attendUrl(a.id))}>
                              {a.status === "COMPLETED" ? "Ver ficha" : "Atender"}
                            </Button>
                          ) : null
                        }
                      />
                    );
                  })}
                </List>
              )}
            </Card>
          </div>

          {data.recent.length ? (
            <Card padded={false} className="overflow-hidden">
              <div className="px-5 pt-5">
                <CardHeader title="Cerradas hace poco" />
              </div>
              <List className="mt-3 rounded-none border-x-0 border-b-0 shadow-none">
                {data.recent.map((v, i) => (
                  <ListRow
                    key={v.id}
                    index={i}
                    title={v.patientName}
                    meta={`${chileShortDate(v.startedAt)} · ${chileTime(v.startedAt)}`}
                    href={v.appointmentId ? attendUrl(v.appointmentId) : undefined}
                  />
                ))}
              </List>
            </Card>
          ) : null}
        </>
      )}

      <WalkIn open={walkIn} onClose={() => setWalkIn(false)} onDone={() => { setWalkIn(false); void load(); refreshShell(); }} />
    </div>
  );
}

type Hit = { id: string; firstName: string; lastName: string; run: string };

/** Atención sin cita: registra el inicio de una atención para un paciente que no estaba agendado. */
function WalkIn({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [picked, setPicked] = useState<Hit | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      setHits(null);
      setPicked(null);
      setError(null);
    }
  }, [open]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits(null);
      return;
    }
    const t = window.setTimeout(async () => {
      const res = await fetch(`/api/patients?q=${encodeURIComponent(q.trim())}&pageSize=6`).catch(() => null);
      const json = await res?.json().catch(() => null);
      setHits(json?.ok ? json.items : []);
    }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const save = async () => {
    if (!picked) return setError("Elige al paciente.");
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/clinical-visits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patientId: picked.id }) });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo registrar la atención.");
      toast({ tone: "success", message: `Atención de ${picked.firstName} ${picked.lastName} registrada.` });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo registrar la atención.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title="Atención sin cita"
      description="Para un paciente que llegó sin hora. Queda registrado quién atendió y cuándo."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button loading={saving} disabled={!picked} onClick={() => void save()}>Registrar atención</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {picked ? (
          <div className="flex items-center gap-3 zs-glass-inner rounded-[16px] px-3 py-2.5">
            <Avatar name={`${picked.firstName} ${picked.lastName}`} size={36} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-ink">{picked.firstName} {picked.lastName}</p>
              <p className="text-xs text-ink-2">RUT {picked.run}</p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>Cambiar</Button>
          </div>
        ) : (
          <>
            <Input icon={Search} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre o RUT del paciente" aria-label="Buscar paciente" />
            {hits && hits.length === 0 ? <p className="text-sm text-ink-2">No encontramos a nadie con ese dato. La secretaria puede agregarlo en Pacientes.</p> : null}
            {hits && hits.length ? (
              <List>
                {hits.map((h, i) => (
                  <ListRow key={h.id} index={i} onClick={() => setPicked(h)} leading={<Avatar name={`${h.firstName} ${h.lastName}`} size={32} />} title={`${h.firstName} ${h.lastName}`} meta={`RUT ${h.run}`} />
                ))}
              </List>
            ) : null}
          </>
        )}
        {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p> : null}
      </div>
    </SidePanel>
  );
}
