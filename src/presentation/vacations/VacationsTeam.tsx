"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarCheck, CalendarOff, CalendarX2, Palmtree } from "lucide-react";
import { Avatar, Badge, Button, Card, CardHeader, Chip, EmptyState, ErrorState, Input, SkeletonRows, useConfirm, useToast } from "@/presentation/ui";

type VacationItem = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  startDate: string;
  endDate: string;
  note: string;
  status: "pending" | "approved" | "rejected";
};

type ProfessionalLimit = {
  userId: string;
  userName: string;
  userEmail: string;
  maxConsecutiveDays: number;
  usedDays: number;
  availableDays: number;
  annualDays: number;
};

type Filter = "all" | VacationItem["status"];

const STATUS: Record<VacationItem["status"], { label: string; tone: "warning" | "success" | "neutral" }> = {
  pending: { label: "Por revisar", tone: "warning" },
  approved: { label: "Aprobada", tone: "success" },
  rejected: { label: "Rechazada", tone: "neutral" },
};

const dayFmt = new Intl.DateTimeFormat("es-CL", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const fmtDay = (d: string) => dayFmt.format(new Date(`${d}T12:00:00Z`));

/**
 * Vacaciones del equipo (sesión 9): solicitudes por revisar primero; al aprobar, la agenda del
 * profesional queda bloqueada esos días (agenda, reserva online y planes). Límite de días seguidos
 * por persona más abajo.
 */
export default function VacationsTeam() {
  const toast = useToast();
  const confirm = useConfirm();
  const [requests, setRequests] = useState<VacationItem[]>([]);
  const [professionals, setProfessionals] = useState<ProfessionalLimit[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [filter, setFilter] = useState<Filter | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/vacations/team", { credentials: "include", cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error();
      setRequests(data.requests ?? []);
      setProfessionals(data.professionals ?? []);
      setDrafts(Object.fromEntries((data.professionals ?? []).map((p: ProfessionalLimit) => [p.userId, String(p.maxConsecutiveDays)])));
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const c = { all: requests.length, pending: 0, approved: 0, rejected: 0 };
    for (const r of requests) c[r.status] += 1;
    return c;
  }, [requests]);

  // Por defecto: las que esperan revisión, si hay; si no, todas.
  const active: Filter = filter ?? (counts.pending ? "pending" : "all");
  const shown = active === "all" ? requests : requests.filter((r) => r.status === active);

  const setRequestStatus = async (item: VacationItem, next: "approved" | "rejected") => {
    if (next === "approved") {
      const ok = await confirm({
        title: `¿Aprobar las vacaciones de ${item.userName}?`,
        message: `Del ${fmtDay(item.startDate)} al ${fmtDay(item.endDate)}. Esos días su agenda queda bloqueada: no se le podrán agendar ni mover citas, y no aparecerá en la reserva online.`,
        confirmLabel: "Sí, aprobar",
      });
      if (!ok) return;
    }
    setBusy(item.id);
    try {
      const res = await fetch("/api/vacations/team", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: item.id, status: next }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo cambiar.");
      toast({ tone: "success", message: next === "approved" ? `Aprobadas. La agenda de ${item.userName} quedó bloqueada esos días.` : "Solicitud rechazada." });
      await load();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo cambiar." });
    } finally {
      setBusy(null);
    }
  };

  const saveLimit = async (p: ProfessionalLimit) => {
    const value = Number(drafts[p.userId]);
    if (!Number.isInteger(value) || value < 1 || value > 60) {
      toast({ tone: "error", message: "Escribe un número de días entre 1 y 60." });
      return;
    }
    setBusy(`limit:${p.userId}`);
    try {
      const res = await fetch("/api/vacations/team", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: p.userId, maxConsecutiveDays: value }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo guardar.");
      toast({ tone: "success", message: `${p.userName}: hasta ${value} días seguidos.` });
      await load();
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo guardar." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <header>
        <h1 className="font-display text-3xl font-bold text-ink">Vacaciones del equipo</h1>
        <p className="mt-1 text-sm text-ink-2">Revisa las solicitudes. Al aprobarlas, la agenda de esa persona queda bloqueada esos días.</p>
      </header>

      {status === "error" ? (
        <Card><ErrorState title="No pudimos cargar las vacaciones" onRetry={() => void load()} /></Card>
      ) : (
        <>
          <Card padded={false} className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
              <CardHeader title="Solicitudes" />
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar solicitudes">
                <Chip label="Por revisar" count={counts.pending} selected={active === "pending"} onClick={() => setFilter("pending")} />
                <Chip label="Aprobadas" count={counts.approved} selected={active === "approved"} onClick={() => setFilter("approved")} />
                <Chip label="Rechazadas" count={counts.rejected} selected={active === "rejected"} onClick={() => setFilter("rejected")} />
                <Chip label="Todas" count={counts.all} selected={active === "all"} onClick={() => setFilter("all")} />
              </div>
            </div>
            {status === "loading" ? (
              <div className="p-5"><SkeletonRows rows={3} /></div>
            ) : shown.length === 0 ? (
              <EmptyState
                icon={Palmtree}
                title={active === "pending" ? "No hay solicitudes por revisar" : "No hay solicitudes aquí"}
                description="Cada profesional pide sus vacaciones desde Configuración → Mis vacaciones."
              />
            ) : (
              <ul className="mt-4 divide-y divide-line border-t border-line">
                {shown.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                    <Avatar name={item.userName} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink">{item.userName}</p>
                      <p className="text-sm text-ink-2">
                        {fmtDay(item.startDate)} → {fmtDay(item.endDate)}
                        {item.note ? <span className="text-ink-3"> · {item.note}</span> : null}
                      </p>
                    </div>
                    <Badge tone={STATUS[item.status].tone}>{STATUS[item.status].label}</Badge>
                    <div className="flex gap-2">
                      {item.status !== "approved" ? (
                        <Button size="sm" icon={CalendarCheck} loading={busy === item.id} onClick={() => void setRequestStatus(item, "approved")}>Aprobar</Button>
                      ) : null}
                      {item.status !== "rejected" ? (
                        <Button size="sm" variant="secondary" icon={CalendarX2} disabled={busy === item.id} onClick={() => void setRequestStatus(item, "rejected")}>
                          {item.status === "approved" ? "Anular" : "Rechazar"}
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card padded={false} className="overflow-hidden">
            <div className="px-5 pt-5">
              <CardHeader title="Días por persona" description="Saldo del año y cuántos días seguidos puede pedir cada uno." />
            </div>
            {status === "loading" ? (
              <div className="p-5"><SkeletonRows rows={4} /></div>
            ) : professionals.length === 0 ? (
              <EmptyState icon={CalendarOff} title="No hay personas en el equipo" />
            ) : (
              <ul className="mt-4 divide-y divide-line border-t border-line">
                {professionals.map((p) => {
                  const changed = drafts[p.userId] !== String(p.maxConsecutiveDays);
                  return (
                    <li key={p.userId} className="flex flex-wrap items-center gap-3 px-5 py-3">
                      <Avatar name={p.userName} size={32} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-ink">{p.userName}</p>
                        <p className="text-sm text-ink-3">Usó {p.usedDays} de {p.annualDays} días · le quedan {p.availableDays}</p>
                      </div>
                      <label className="flex items-center gap-2 text-sm text-ink-2">
                        Hasta
                        <span className="block w-20">
                          <Input
                            type="number"
                            min={1}
                            max={60}
                            inputMode="numeric"
                            aria-label={`Días seguidos permitidos para ${p.userName}`}
                            value={drafts[p.userId] ?? ""}
                            onChange={(e) => setDrafts((d) => ({ ...d, [p.userId]: e.target.value }))}
                          />
                        </span>
                        días seguidos
                      </label>
                      <Button size="sm" variant={changed ? "primary" : "secondary"} disabled={!changed} loading={busy === `limit:${p.userId}`} onClick={() => void saveLimit(p)}>
                        Guardar
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
