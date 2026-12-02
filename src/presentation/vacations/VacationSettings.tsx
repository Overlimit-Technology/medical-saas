"use client";

import { DateField } from "@/presentation/ui/DateField";
import { useEffect, useState } from "react";
import { CalendarDays, Hourglass, Palmtree, Send } from "lucide-react";
import { Badge, Button, Card, CardHeader, EmptyState, Field, SkeletonRows, Textarea, useToast } from "@/presentation/ui";
import { countBusinessDaysInclusive } from "@/lib/dates/businessDays";

type VacationItem = {
  id: string;
  startDate: string;
  endDate: string;
  note: string;
  status: "pending" | "approved" | "rejected";
};

type VacationSummary = {
  year: number;
  annualDays: number;
  usedDays: number;
  availableDays: number;
  maxConsecutiveDays: number;
};

type FormState = {
  startDate: string;
  endDate: string;
  note: string;
};

const STATUS: Record<VacationItem["status"], { label: string; tone: "warning" | "success" | "neutral" }> = {
  pending: { label: "Por revisar", tone: "warning" },
  approved: { label: "Aprobada", tone: "success" },
  rejected: { label: "Rechazada", tone: "neutral" },
};

const dayFmt = new Intl.DateTimeFormat("es-CL", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtDay = (d: string) => dayFmt.format(new Date(`${d}T12:00:00Z`));

/** Mis vacaciones (sesión 9): pedir días y ver el estado. Al aprobarse, la agenda queda bloqueada esos días. */
export default function VacationSettings() {
  const toast = useToast();
  const [items, setItems] = useState<VacationItem[]>([]);
  const [summary, setSummary] = useState<VacationSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>({
    startDate: "",
    endDate: "",
    note: "",
  });

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/vacations/me", { credentials: "include", cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "No se pudieron cargar tus vacaciones.");
      setItems(data.items ?? []);
      setSummary(data.summary ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar tus vacaciones.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/vacations/me", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "No se pudo guardar.");
      setForm({ startDate: "", endDate: "", note: "" });
      toast({ tone: "success", message: "Solicitud enviada. Te avisaremos cuando la revisen." });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  }

  const hasRange = Boolean(form.startDate && form.endDate);
  const selectedDays =
    hasRange && form.endDate >= form.startDate
      ? countBusinessDaysInclusive(form.startDate, form.endDate)
      : 0;
  const remainingDays = summary ? summary.availableDays - selectedDays : 0;
  const exceedsMaxConsecutive = summary ? selectedDays > summary.maxConsecutiveDays : false;
  const exceedsAvailable = summary ? selectedDays > summary.availableDays : false;
  const isInvalidSelection = exceedsMaxConsecutive || exceedsAvailable || selectedDays <= 0;

  const bannerTone = exceedsMaxConsecutive || exceedsAvailable
    ? "bg-danger-soft border-danger/30 text-danger"
    : hasRange && remainingDays <= 2
      ? "bg-warning-soft border-warning/30 text-warning"
      : "bg-accent-soft border-accent/30 text-accent-strong";

  return (
    <Card className="flex flex-col gap-5">
      <CardHeader title="Mis vacaciones" description="Pide tus días aquí. Cuando las aprueben, tu agenda queda bloqueada esas fechas." />

      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <div className={`rounded-xl border p-3 text-sm transition-colors ${bannerTone}`} role="status">
          <div className="flex items-start gap-2">
            {hasRange ? <Hourglass className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
            <div>
              {!hasRange && summary ? (
                <p>Te quedan <strong>{summary.availableDays}</strong> días hábiles de vacaciones en {summary.year}. Puedes pedir hasta {summary.maxConsecutiveDays} seguidos.</p>
              ) : null}
              {hasRange && summary && !exceedsMaxConsecutive && !exceedsAvailable ? (
                <p>Son <strong>{selectedDays}</strong> días hábiles. Te quedarían <strong>{remainingDays}</strong>.</p>
              ) : null}
              {hasRange && summary && exceedsMaxConsecutive ? (
                <p>Puedes pedir hasta <strong>{summary.maxConsecutiveDays}</strong> días seguidos. Si necesitas más, habla con administración.</p>
              ) : null}
              {hasRange && summary && !exceedsMaxConsecutive && exceedsAvailable ? (
                <p>Esas fechas suman más que tu saldo (<strong>{summary.availableDays}</strong> días).</p>
              ) : null}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Desde" required>
            <DateField value={form.startDate} onChange={(v) => setForm((prev) => ({ ...prev, startDate: v }))} allowClear={false} />
          </Field>
          <Field label="Hasta" required>
            <DateField min={form.startDate || undefined} value={form.endDate} onChange={(v) => setForm((prev) => ({ ...prev, endDate: v }))} allowClear={false} />
          </Field>
        </div>
        <Field label="Comentario" optional>
          <Textarea rows={2} value={form.note} onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))} placeholder="Ej.: vacaciones familiares" />
        </Field>
        {error ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p> : null}
        <div className="flex justify-end">
          <Button type="submit" icon={Send} loading={saving} disabled={isInvalidSelection}>Pedir vacaciones</Button>
        </div>
      </form>

      <div>
        <p className="mb-2 text-sm font-medium text-ink">Mis solicitudes</p>
        {loading ? (
          <SkeletonRows rows={2} />
        ) : items.length === 0 ? (
          <EmptyState compact icon={Palmtree} title="Todavía no has pedido vacaciones" />
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {items.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{fmtDay(item.startDate)} → {fmtDay(item.endDate)}</p>
                  {item.note ? <p className="truncate text-sm text-ink-3">{item.note}</p> : null}
                </div>
                <Badge tone={STATUS[item.status].tone}>{STATUS[item.status].label}</Badge>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
