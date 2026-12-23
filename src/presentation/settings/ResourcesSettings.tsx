"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ClipboardList, Plus, Trash2, Wrench } from "lucide-react";
import { Badge, Button, Chip, Field, Input, Select, cn } from "@/presentation/ui";
import { Loading, Notice, PageHead } from "@/presentation/ui/zs";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { MaintenancePanel } from "./MaintenancePanel";

/**
 * PA11 · Configuración › Recursos. Boxes (vienen de Configuración › Boxes), salas y equipos de la sede;
 * cuáles están en mantención; y qué salas o equipos necesita cada tratamiento. Un requisito con varias
 * opciones («Sala 1 o Sala 2») se cubre con la que esté libre al agendar.
 */
type Kind = "BOX" | "ROOM" | "EQUIPMENT";
type Resource = {
  id: string;
  name: string;
  kind: Kind;
  status: "ACTIVE" | "MAINTENANCE";
  notes: string | null;
  boxId: string | null;
  /** F-011: unidades iguales (lo pueden usar a la vez tantas citas como unidades tenga). */
  units: number;
  treatments: number;
  // F-029
  nextMaintenance: string | null;
  maintenanceState: "ok" | "soon" | "overdue" | null;
};
const shortDay = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
type Treatment = { id: string; name: string; requirements: Array<{ slot: number; options: Array<{ resourceId: string; name: string }> }> };

const KIND_LABEL: Record<Kind, string> = { BOX: "Box", ROOM: "Sala", EQUIPMENT: "Equipo" };

async function call(url: string, init: RequestInit) {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo guardar.");
  return j;
}

const LIGHT = [
  { key: "overdue", label: "Vencidas", dot: "bg-danger" },
  { key: "soon", label: "Por vencer (30 días)", dot: "bg-warning" },
  { key: "ok", label: "Al día", dot: "bg-success" },
] as const;
const rank = (r: Resource) => (r.maintenanceState === "overdue" ? 0 : r.maintenanceState === "soon" ? 1 : r.maintenanceState === "ok" ? 2 : r.kind === "BOX" ? 4 : 3);

export default function ResourcesSettings() {
  const toast = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState<Resource[] | null>(null);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"ROOM" | "EQUIPMENT">("EQUIPMENT");
  // Edición de lo que pide un tratamiento: lista de requisitos, cada uno con sus alternativas.
  const [only, setOnly] = useState<"overdue" | "soon" | "ok" | null>(null);
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ treatmentId: string; rows: string[][] } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [r, t] = await Promise.all([
        fetch("/api/resources", { cache: "no-store" }).then((x) => x.json()),
        fetch("/api/resources/treatments", { cache: "no-store" }).then((x) => x.json()),
      ]);
      if (!r?.ok) throw new Error(r?.error ?? "No se pudieron cargar los equipos.");
      setItems(r.items);
      setCanEdit(r.canEdit === true);
      setTreatments(t?.ok ? t.items : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar los equipos.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await fn();
      toast({ tone: "success", message: done });
      await load();
      return true;
    } catch (e) {
      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo guardar." });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const add = async () => {
    if (!name.trim()) return toast({ tone: "error", message: "Escribe el nombre." });
    const ok = await run("new", () => call("/api/resources", { method: "POST", body: JSON.stringify({ name: name.trim(), kind }) }), `${KIND_LABEL[kind]} agregado.`);
    if (ok) setName("");
  };

  const toggleMaintenance = (r: Resource) =>
    run(
      r.id,
      () => call(`/api/resources/${r.id}`, { method: "PATCH", body: JSON.stringify({ status: r.status === "MAINTENANCE" ? "ACTIVE" : "MAINTENANCE" }) }),
      r.status === "MAINTENANCE" ? `${r.name} vuelve a estar disponible.` : `${r.name} quedó en mantención: no se puede reservar.`,
    );

  const setUnits = (r: Resource, units: number) =>
    run(r.id, () => call(`/api/resources/${r.id}`, { method: "PATCH", body: JSON.stringify({ units }) }), units === 1 ? `${r.name}: una unidad.` : `${r.name}: ${units} unidades.`);

  const remove = async (r: Resource) => {
    const yes = await confirm({ title: `¿Quitar «${r.name}»?`, message: r.treatments ? `Deja de pedirse en ${r.treatments === 1 ? "1 tratamiento" : `${r.treatments} tratamientos`}.` : "Ya no se podrá reservar.", confirmLabel: "Quitar", tone: "danger" });
    if (yes) await run(r.id, () => call(`/api/resources/${r.id}`, { method: "DELETE" }), "Listo, lo quitamos.");
  };

  const saveRequirements = async () => {
    if (!editing) return;
    const rows = editing.rows.filter((r) => r.length > 0);
    const ok = await run("req", () => call("/api/resources/treatments", { method: "PUT", body: JSON.stringify({ treatmentId: editing.treatmentId, requirements: rows }) }), "Recursos del tratamiento guardados.");
    if (ok) setEditing(null);
  };

  // Semáforo: solo lo que tiene mantención programada.
  const light = { overdue: 0, soon: 0, ok: 0 };
  for (const r of items ?? []) if (r.maintenanceState) light[r.maintenanceState] += 1;
  const shown = (items ?? []).filter((r) => !only || r.maintenanceState === only).sort((a, b) => rank(a) - rank(b) || (a.nextMaintenance ?? "9").localeCompare(b.nextMaintenance ?? "9"));

  const bookable = (items ?? []).filter((r) => r.kind !== "BOX");

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        back={
          <Link href="/configuracion" aria-label="Volver a Configuración" className="mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-2 hover:text-ink">
            <ChevronLeft className="h-4 w-4" />
          </Link>
        }
        title="Equipos"
        accent="y mantención"
        lead="Tus máquinas y salas, y cuándo le toca revisión a cada una."
      />

      {error ? <Notice tone="err">{error}</Notice> : null}
      {!items && !error ? <Loading /> : null}

      {items ? (
        <>
          {canEdit ? null : <Notice>Solo quien administra boxes puede hacer cambios aquí.</Notice>}

          <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Semáforo de mantenciones">
            {LIGHT.map((l) => (
              <button key={l.key} type="button" aria-pressed={only === l.key} onClick={() => setOnly(only === l.key ? null : l.key)} className={cn("flex items-center gap-3 rounded-2xl border p-4 text-left transition", only === l.key ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-ink-3")}>
                <span aria-hidden className={cn("h-4 w-4 shrink-0 rounded-full", l.dot)} />
                <span className="flex-1 text-sm font-medium text-ink">{l.label}</span>
                <span className="font-display text-2xl font-bold tabular-nums text-ink">{light[l.key]}</span>
              </button>
            ))}
          </div>

          <section className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="font-semibold text-ink">Tus equipos y salas</h2>
            <ul className="mt-2 divide-y divide-line">
              {shown.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-medium text-ink">
                      {r.name}
                      {r.status === "MAINTENANCE" ? <Badge tone="warning">En mantención</Badge> : null}
                    </p>
                    <p className="text-xs text-ink-2">
                      {KIND_LABEL[r.kind]}
                      {r.units > 1 ? ` · ${r.units} unidades` : ""}
                      {r.kind === "BOX" ? " · se edita en Boxes y salas" : r.treatments ? ` · lo ${r.treatments === 1 ? "pide 1 tratamiento" : `piden ${r.treatments} tratamientos`}` : ""}
                      {r.nextMaintenance ? ` · próxima mantención ${shortDay(r.nextMaintenance)}` : ""}
                    </p>
                    {r.maintenanceState === "overdue" ? <Badge tone="danger">Vencida</Badge> : r.maintenanceState === "soon" ? <Badge tone="warning">Por vencer</Badge> : null}
                  </div>
                  {canEdit ? (
                    <div className="flex items-center gap-1">
                      {r.kind !== "BOX" ? (
                        <label className="flex items-center gap-1.5 text-xs text-ink-2">
                          Unidades
                          <select
                            aria-label={`Unidades de ${r.name}`}
                            value={r.units}
                            disabled={busy === r.id}
                            onChange={(e) => void setUnits(r, Number(e.target.value))}
                            className="h-8 rounded-lg border border-line bg-surface px-1.5 text-sm text-ink"
                          >
                            {Array.from({ length: Math.max(20, r.units) }, (_, i) => i + 1).map((n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                      <Button size="sm" variant="ghost" icon={ClipboardList} onClick={() => setSheetId(r.id)}>
                        {r.maintenanceState === "overdue" || r.maintenanceState === "soon" ? "Ya se hizo la mantención" : "Ver ficha"}
                      </Button>
                      <Button size="sm" variant={r.status === "MAINTENANCE" ? "secondary" : "ghost"} icon={Wrench} loading={busy === r.id} onClick={() => void toggleMaintenance(r)}>
                        {r.status === "MAINTENANCE" ? "Ya se puede usar" : "Dejar fuera de uso"}
                      </Button>
                      {r.kind !== "BOX" ? <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Quitar ${r.name}`} onClick={() => void remove(r)} /> : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            {canEdit ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
                <Field label="Nueva sala o equipo">
                  <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ej.: Láser CO2, Sala de procedimientos" />
                </Field>
                <Field label="Tipo">
                  <Select value={kind} onChange={(v) => setKind(v as "ROOM" | "EQUIPMENT")} options={[{ value: "EQUIPMENT", label: "Equipo" }, { value: "ROOM", label: "Sala" }]} />
                </Field>
                <Button icon={Plus} loading={busy === "new"} onClick={() => void add()}>Agregar</Button>
              </div>
            ) : null}
          </section>

          <section className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="font-semibold text-ink">Qué necesita cada tratamiento</h2>
            <p className="text-sm text-ink-2">Al agendar un plan con ese tratamiento, la cita reserva sola lo que pide. Si un requisito tiene varias opciones, toma la que esté libre.</p>
            {bookable.length === 0 ? <p className="mt-3 text-sm text-ink-3">Agrega primero una sala o un equipo.</p> : null}
            {treatments.length === 0 ? <p className="mt-3 text-sm text-ink-3">La sede no tiene tratamientos.</p> : null}
            <ul className="mt-2 divide-y divide-line">
              {treatments.map((t) => {
                const open = editing?.treatmentId === t.id;
                return (
                  <li key={t.id} className="py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink">{t.name}</p>
                        <p className="text-xs text-ink-2">
                          {t.requirements.length ? t.requirements.map((r) => r.options.map((o) => o.name).join(" o ")).join(" + ") : "No pide salas ni equipos"}
                        </p>
                      </div>
                      {canEdit && bookable.length && !open ? (
                        <Button size="sm" variant="ghost" onClick={() => setEditing({ treatmentId: t.id, rows: t.requirements.length ? t.requirements.map((r) => r.options.map((o) => o.resourceId)) : [[]] })}>
                          Cambiar
                        </Button>
                      ) : null}
                    </div>
                    {open && editing ? (
                      <div className="mt-2 flex flex-col gap-3 rounded-xl border border-line p-3">
                        {editing.rows.map((row, i) => (
                          <fieldset key={i}>
                            <legend className="mb-1.5 text-xs font-medium text-ink-2">Requisito {i + 1} {row.length > 1 ? "· basta uno de estos" : ""}</legend>
                            <div className="flex flex-wrap gap-2">
                              {bookable.map((r) => {
                                const inOther = editing.rows.some((other, j) => j !== i && other.includes(r.id));
                                return (
                                  <Chip
                                    key={r.id}
                                    label={r.name}
                                    selected={row.includes(r.id)}
                                    onClick={() =>
                                      inOther
                                        ? toast({ tone: "error", message: `${r.name} ya está en otro requisito.` })
                                        : setEditing({ ...editing, rows: editing.rows.map((x, j) => (j === i ? (x.includes(r.id) ? x.filter((y) => y !== r.id) : [...x, r.id]) : x)) })
                                    }
                                  />
                                );
                              })}
                            </div>
                          </fieldset>
                        ))}
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="ghost" icon={Plus} onClick={() => setEditing({ ...editing, rows: [...editing.rows, []] })}>Agregar requisito</Button>
                          <span className="flex-1" />
                          <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button>
                          <Button size="sm" loading={busy === "req"} onClick={() => void saveRequirements()}>Guardar</Button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      ) : null}
      <MaintenancePanel resourceId={sheetId} canEdit={canEdit} onClose={() => setSheetId(null)} onChanged={() => void load()} />
    </div>
  );
}
