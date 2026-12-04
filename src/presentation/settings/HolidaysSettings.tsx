"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarOff, ChevronLeft, ChevronRight, Plus, Undo2 } from "lucide-react";
import { Button, DateField, Field, Input, Select } from "@/presentation/ui";
import { Loading, Notice, PageHead } from "@/presentation/ui/zs";
import { useToast } from "@/presentation/common/dialogs";

/**
 * PA01 · Configuración › Feriados y cierres. Los feriados de Chile se cargan por año con `scripts/sync-holidays.ts`;
 * aquí la sede elige su región (feriados regionales), marca los feriados que trabaja y agrega cierres propios. Al
 * cerrar un día con citas tomadas, muestra cuáles hay que mover.
 */
type Data = {
  year: number;
  regionCode: string | null;
  regions: Array<{ code: string; name: string }>;
  sources: string[];
  holidays: Array<{ date: string; name: string; regional: boolean; worked: boolean }>;
  closures: Array<{ id: string; date: string; name: string | null }>;
  conflicts: Array<{ id: string; startAt: string; patientName: string; doctorName: string; closedName: string }>;
  canEdit: boolean;
};
type Affected = Array<{ id: string; startAt: string; patientName: string; doctorName: string }>;

const TZ = "America/Santiago";
const dayLabel = (d: string) => {
  const s = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${d}T12:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const whenLabel = (iso: string) =>
  new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

export default function HolidaysSettings() {
  const toast = useToast();
  const [year, setYear] = useState(() => Number(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric" }).format(new Date())));
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [affected, setAffected] = useState<{ title: string; items: Affected } | null>(null);
  const [newDate, setNewDate] = useState("");
  const [newName, setNewName] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/clinic-settings/holidays?year=${year}`, { cache: "no-store" });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudieron cargar los feriados.");
      setData(j as Data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar los feriados.");
    }
  }, [year]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (key: string, body: Record<string, unknown>, done: string, affectedTitle?: string) => {
    setBusy(key);
    try {
      const res = await fetch("/api/clinic-settings/holidays", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo guardar.");
      toast({ tone: "success", message: done });
      if (affectedTitle && j.affected?.length) setAffected({ title: affectedTitle, items: j.affected });
      await load();
      return true;
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo guardar." });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const addClosure = async () => {
    if (!newDate) return toast({ tone: "error", message: "Elige el día." });
    const ok = await send("new", { action: "close", date: newDate, name: newName.trim() || null }, "Cierre agregado.", `Citas del ${dayLabel(newDate)} por mover`);
    if (ok) {
      setNewDate("");
      setNewName("");
    }
  };

  const readOnly = data ? !data.canEdit : true;

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        back={
          <Link href="/configuracion" aria-label="Volver a Configuración" className="mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-2 hover:text-ink">
            <ChevronLeft className="h-4 w-4" />
          </Link>
        }
        tag="Configuración"
        title="Feriados"
        accent="y cierres"
        lead="Los días feriados y los cierres de la sede no se ofrecen en la reserva online, no se pueden agendar y la lista de espera no los usa. La agenda muestra su nombre."
      />

      {error ? <Notice tone="err">{error}</Notice> : null}
      {!data && !error ? <Loading /> : null}

      {data ? (
        <>
          {data.canEdit ? null : <Notice>Solo la administración de la sede puede cambiar los feriados y cierres.</Notice>}

          {affected ? (
            <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950" role="status">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">{affected.title}</p>
                <button type="button" className="text-sm underline" onClick={() => setAffected(null)}>Cerrar</button>
              </div>
              <AppointmentList items={affected.items} />
            </section>
          ) : null}

          {data.conflicts.length ? (
            <section className="rounded-2xl border border-line bg-surface p-4">
              <p className="font-semibold text-ink">Citas en feriados o cierres (próximos 6 meses)</p>
              <p className="text-sm text-ink-2">Siguen agendadas: muévelas o avisa al paciente desde la agenda.</p>
              <AppointmentList items={data.conflicts} />
            </section>
          ) : null}

          <section className="rounded-2xl border border-line bg-surface p-4">
            <Field label="Región de la sede" hint="Para sumar los feriados regionales (por ejemplo, Arica o Ñuble).">
              <Select
                value={data.regionCode ?? ""}
                disabled={readOnly || busy !== null}
                onChange={(v) => void send("region", { action: "region", regionCode: v || null }, "Región guardada.")}
                options={[{ value: "", label: "Sin región (solo feriados nacionales)" }, ...data.regions.map((r) => ({ value: r.code, label: r.name }))]}
              />
            </Field>
          </section>

          <section className="rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-ink">Feriados de {data.year}</h2>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="ghost" icon={ChevronLeft} onClick={() => setYear((y) => y - 1)} aria-label="Año anterior">{String(data.year - 1)}</Button>
                <Button size="sm" variant="ghost" iconRight={ChevronRight} onClick={() => setYear((y) => y + 1)} aria-label="Año siguiente">{String(data.year + 1)}</Button>
              </div>
            </div>
            {data.holidays.length === 0 ? (
              <p className="mt-3 text-sm text-ink-2">Aún no hay feriados cargados para {data.year}. Se cargan con el script de feriados (lo hace el equipo de Zensya).</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {data.holidays.map((h) => (
                  <li key={`${h.date}-${h.name}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className={`text-sm font-medium ${h.worked ? "text-ink-3 line-through" : "text-ink"}`}>{dayLabel(h.date)}</p>
                      <p className="text-xs text-ink-2">
                        {h.name}
                        {h.regional ? " · regional" : ""}
                        {h.worked ? " · la sede trabaja este día" : ""}
                      </p>
                    </div>
                    {data.canEdit ? (
                      h.worked ? (
                        <Button size="sm" variant="ghost" icon={Undo2} loading={busy === h.date} onClick={() => void send(h.date, { action: "clear", date: h.date }, "Ese día vuelve a ser feriado.", `Citas del ${dayLabel(h.date)} por mover`)}>
                          Respetar feriado
                        </Button>
                      ) : (
                        <Button size="sm" variant="secondary" loading={busy === h.date} onClick={() => void send(h.date, { action: "work", date: h.date }, "La sede atenderá ese día.")}>
                          Trabajamos este día
                        </Button>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {data.sources.length ? <p className="mt-2 text-xs text-ink-3">Fuente: {data.sources.join(", ")}.</p> : null}
          </section>

          <section className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="font-semibold text-ink">Cierres de la sede</h2>
            <p className="text-sm text-ink-2">Días en que la sede no atiende aunque no sean feriados (aniversario, inventario, mantención).</p>
            {data.closures.length ? (
              <ul className="mt-3 divide-y divide-line">
                {data.closures.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div>
                      <p className="text-sm font-medium text-ink">{dayLabel(c.date)}</p>
                      <p className="text-xs text-ink-2">{c.name || "Sede cerrada"}</p>
                    </div>
                    {data.canEdit ? (
                      <Button size="sm" variant="ghost" icon={Undo2} loading={busy === c.date} onClick={() => void send(c.date, { action: "clear", date: c.date }, "Cierre quitado.")}>
                        Quitar
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-ink-3">Sin cierres en {data.year}.</p>
            )}
            {data.canEdit ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-[200px_1fr_auto] sm:items-end">
                <Field label="Día">
                  <DateField value={newDate} onChange={setNewDate} />
                </Field>
                <Field label="Motivo" optional>
                  <Input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={120} placeholder="Ej.: Aniversario de la clínica" />
                </Field>
                <Button icon={Plus} loading={busy === "new"} onClick={() => void addClosure()}>
                  Agregar cierre
                </Button>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
    </div>
  );
}

function AppointmentList({ items }: { items: Array<{ id: string; startAt: string; patientName: string; doctorName: string; closedName?: string }> }) {
  return (
    <ul className="mt-2 flex flex-col gap-1">
      {items.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
          <CalendarOff className="h-4 w-4 shrink-0" aria-hidden />
          <span className="font-medium">{whenLabel(a.startAt)}</span>
          <span>{a.patientName}</span>
          {a.doctorName ? <span className="text-ink-2">· {a.doctorName}</span> : null}
          {a.closedName ? <span className="text-ink-2">· {a.closedName}</span> : null}
          <Link href={`/agenda?cita=${a.id}`} className="font-medium underline">Mover</Link>
        </li>
      ))}
    </ul>
  );
}
