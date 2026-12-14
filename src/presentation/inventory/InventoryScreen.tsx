"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeftRight, ClipboardCheck, History, Minus, Package, PackagePlus, Plus, Search, Stethoscope, Trash2, Warehouse } from "lucide-react";
import { Badge, Button, Card, EmptyState, Field, Input, Select, SidePanel, cn } from "@/presentation/ui";
import { Loading, Notice, PageHead, Segmented } from "@/presentation/ui/zs";
import { useConfirm, useToast } from "@/presentation/common/dialogs";

/**
 * F-020 · Inventario de la sede: stock por bodega (y por lote con su vencimiento si el plan los incluye), movimientos,
 * insumos por tratamiento y bodegas. Las reglas viven en `InventoryService` y `src/lib/inventory/inventory.ts`.
 */

type Lot = { warehouseId: string; lotCode: string; expiresAt: string | null; quantity: number; expiry: "expired" | "soon" | "ok" | null };
type Item = {
  id: string;
  name: string;
  sku: string | null;
  category: string | null;
  unit: string;
  minStock: number;
  total: number;
  level: "ok" | "low" | "out";
  lots: Lot[];
  nextExpiry: string | null;
  expiredQty: number;
  soonQty: number;
  supplies: { treatmentId: string; treatmentName: string; quantity: number }[];
};
type Overview = {
  warehouses: { id: string; name: string }[];
  items: Item[];
  limits: { plan: string; warehouses: number | null; products: number | null; lots: boolean };
  can: { manage: boolean; consume: boolean; view: boolean };
  units: string[];
};
type Movement = { id: string; kind: string; label: string; quantity: number; lotCode: string | null; unitCost: number | null; note: string | null; createdAt: string; product: string; unit: string; warehouse: string; actor: string };
type TreatmentRow = { id: string; name: string; supplies: { productId: string; name: string; unit: string; quantity: number }[] };

type Tab = "stock" | "movimientos" | "tratamientos" | "bodegas";
type MoveKind = "IN" | "OUT" | "ADJUST" | "TRANSFER";

const MOVE_LABEL: Record<MoveKind, string> = { IN: "Entrada", OUT: "Salida", ADJUST: "Ajuste por conteo", TRANSFER: "Traslado" };
const MOVE_HELP: Record<MoveKind, string> = {
  IN: "Compra o reposición: suma al stock de la bodega.",
  OUT: "Uso, venta o baja: resta del stock. Sin lote elegido, sale primero lo que vence antes.",
  ADJUST: "Después de contar: deja el stock en lo que realmente hay y guarda el motivo.",
  TRANSFER: "Mueve stock de una bodega a otra, con su lote y vencimiento.",
};

const fmtDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtWhen = (iso: string) => new Date(iso).toLocaleString("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Santiago" });
const plural = (n: number, unit: string) => `${n.toLocaleString("es-CL")} ${unit}${n === 1 || unit === "ml" || unit === "g" ? "" : unit.endsWith("d") ? "es" : "s"}`;

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok || json?.ok === false) throw new Error(json?.error ?? "No se pudo guardar.");
  return json;
}

function LevelBadge({ item }: { item: Item }) {
  if (item.level === "out") return <Badge tone="danger">Agotado</Badge>;
  if (item.level === "low") return <Badge tone="warning">Bajo mínimo</Badge>;
  return <Badge tone="success">Al día</Badge>;
}

export default function InventoryScreen() {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("stock");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"todos" | "bajo" | "vence">("todos");
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Partial<Item> | null>(null);
  const [move, setMove] = useState<{ kind: MoveKind; productId: string } | null>(null);
  const [movements, setMovements] = useState<Movement[] | null>(null);
  const [treatments, setTreatments] = useState<TreatmentRow[] | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/inventario", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "No se pudo cargar el inventario.");
      setData(json);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el inventario.");
    }
  }, []);
  const loadMovements = useCallback(async () => {
    const json = await fetch("/api/inventario/movimientos", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    setMovements(json?.ok ? json.items : []);
  }, []);
  const loadTreatments = useCallback(async () => {
    const json = await fetch("/api/inventario/tratamientos", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    setTreatments(json?.ok ? json.items : []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (tab === "movimientos") void loadMovements();
    if (tab === "tratamientos") void loadTreatments();
  }, [tab, loadMovements, loadTreatments]);

  const refresh = async () => {
    await load();
    if (tab === "movimientos") await loadMovements();
    if (tab === "tratamientos") await loadTreatments();
  };

  const items = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return data.items.filter((i) => {
      if (needle && ![i.name, i.sku ?? "", i.category ?? ""].some((t) => t.toLowerCase().includes(needle))) return false;
      if (filter === "bajo") return i.level !== "ok" && (i.minStock > 0 || i.level === "out");
      if (filter === "vence") return i.expiredQty > 0 || i.soonQty > 0;
      return true;
    });
  }, [data, q, filter]);

  if (error && !data) return <Notice tone="err">{error}</Notice>;
  if (!data) return <Loading />;

  const counts = {
    products: data.items.length,
    low: data.items.filter((i) => i.level === "low").length,
    out: data.items.filter((i) => i.level === "out").length,
    expiring: data.items.filter((i) => i.expiredQty > 0 || i.soonQty > 0).length,
  };
  const opened = openId ? data.items.find((i) => i.id === openId) ?? null : null;
  const wName = (id: string) => data.warehouses.find((w) => w.id === id)?.name ?? "Bodega";

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        title="Inventario"
        accent="de la sede"
        lead="Stock de insumos y productos por bodega, con aviso en Tareas cuando algo queda bajo el mínimo o está por vencer."
        actions={
          data.can.manage ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={PackagePlus} onClick={() => setEditing({ unit: "unidad", minStock: 0 })}>
                Nuevo producto
              </Button>
              <Button icon={Plus} disabled={!data.items.length} onClick={() => setMove({ kind: "IN", productId: data.items[0]?.id ?? "" })}>
                Registrar movimiento
              </Button>
            </div>
          ) : null
        }
      />

      {error ? <Notice tone="err">{error}</Notice> : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Kpi label="Productos" value={counts.products} sub={data.limits.products ? `de ${data.limits.products} en tu plan` : undefined} />
        <Kpi label="Bajo mínimo" value={counts.low} tone={counts.low ? "warning" : undefined} />
        <Kpi label="Agotados" value={counts.out} tone={counts.out ? "danger" : undefined} />
        <Kpi label="Por vencer o vencidos" value={counts.expiring} tone={counts.expiring ? "warning" : undefined} sub={data.limits.lots ? undefined : "Lotes y vencimientos: plan Enterprise"} />
      </div>

      <Segmented<Tab>
        label="Vista del inventario"
        value={tab}
        onChange={setTab}
        items={[
          { id: "stock", label: "Stock", icon: Package },
          { id: "movimientos", label: "Movimientos", icon: History },
          { id: "tratamientos", label: "Insumos por tratamiento", icon: Stethoscope },
          { id: "bodegas", label: "Bodegas", icon: Warehouse, count: data.warehouses.length },
        ]}
      />

      {tab === "stock" ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="min-w-[14rem] flex-1">
              <Input icon={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, código o categoría" aria-label="Buscar producto" />
            </div>
            <div className="flex gap-1" role="group" aria-label="Filtrar">
              {(
                [
                  ["todos", "Todos"],
                  ["bajo", "Bajo mínimo o agotados"],
                  ["vence", "Por vencer"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={filter === k}
                  onClick={() => setFilter(k)}
                  className={cn("rounded-full border px-3 py-1.5 text-sm font-medium transition", filter === k ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-2 hover:text-ink")}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {data.items.length === 0 ? (
            <EmptyState title="Todavía no hay productos" description={data.can.manage ? "Crea el primero con «Nuevo producto» y después registra su entrada." : "Quien administra el inventario puede cargar los productos."} />
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-3">Nada coincide con la búsqueda o el filtro.</p>
          ) : (
            <ul className="divide-y divide-line">
              {items.map((i) => (
                <li key={i.id}>
                  <button type="button" onClick={() => setOpenId(i.id)} className="flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left hover:bg-surface-2/50">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{i.name}</span>
                      <span className="block truncate text-xs text-ink-3">{[i.sku, i.category, i.minStock ? `mínimo ${i.minStock}` : null].filter(Boolean).join(" · ") || "Sin código ni categoría"}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      {i.expiredQty ? <Badge tone="danger">{i.expiredQty} vencidos</Badge> : i.soonQty ? <Badge tone="warning">Vence {i.nextExpiry ? fmtDay(i.nextExpiry) : "pronto"}</Badge> : null}
                      <span className="text-sm font-semibold tabular-nums text-ink">{plural(i.total, i.unit)}</span>
                      <LevelBadge item={i} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      {tab === "movimientos" ? (
        <Card>
          {!movements ? (
            <Loading />
          ) : movements.length === 0 ? (
            <EmptyState title="Sin movimientos" description="Las entradas, salidas, ajustes y traslados quedan aquí, con quién y cuándo." />
          ) : (
            <ul className="divide-y divide-line">
              {movements.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">
                      {m.label} · {m.product}
                      {m.lotCode ? <span className="text-ink-3"> · lote {m.lotCode}</span> : null}
                    </span>
                    <span className="block truncate text-xs text-ink-3">
                      {fmtWhen(m.createdAt)} · {m.warehouse} · {m.actor}
                      {m.note ? ` · ${m.note}` : ""}
                    </span>
                  </span>
                  <span className={cn("text-sm font-semibold tabular-nums", m.quantity > 0 ? "text-success" : "text-danger")}>
                    {m.quantity > 0 ? "+" : "−"}
                    {plural(Math.abs(m.quantity), m.unit)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      {tab === "tratamientos" ? (
        <TreatmentSupplies data={data} treatments={treatments} onChanged={refresh} />
      ) : null}

      {tab === "bodegas" ? (
        <Card>
          <ul className="divide-y divide-line">
            {data.warehouses.map((w) => {
              const qty = data.items.reduce((n, i) => n + i.lots.filter((l) => l.warehouseId === w.id).reduce((m, l) => m + l.quantity, 0), 0);
              return (
                <li key={w.id} className="flex items-center justify-between gap-3 py-3">
                  <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <Warehouse className="h-4 w-4 text-ink-3" aria-hidden /> {w.name}
                    <span className="text-xs font-normal text-ink-3">{qty ? `${qty.toLocaleString("es-CL")} en stock` : "vacía"}</span>
                  </span>
                  {data.can.manage && data.warehouses.length > 1 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Trash2}
                      aria-label={`Archivar ${w.name}`}
                      onClick={async () => {
                        if (!(await confirm({ title: `¿Archivar ${w.name}?`, message: "Solo se puede archivar una bodega vacía. Su historial se conserva.", confirmLabel: "Archivar" }))) return;
                        try {
                          await send(`/api/inventario/bodegas/${w.id}`, "DELETE");
                          toast({ tone: "success", message: "Bodega archivada." });
                          void refresh();
                        } catch (e) {
                          toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo archivar." });
                        }
                      }}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
          {data.can.manage ? <NewWarehouse limit={data.limits.warehouses} used={data.warehouses.length} onCreated={refresh} /> : null}
        </Card>
      ) : null}

      <ProductPanel
        item={opened}
        data={data}
        wName={wName}
        onClose={() => setOpenId(null)}
        onEdit={(i) => setEditing(i)}
        onMove={(kind, productId) => setMove({ kind, productId })}
        onArchived={() => {
          setOpenId(null);
          void refresh();
        }}
      />
      <ProductForm
        value={editing}
        units={data.units}
        onClose={() => setEditing(null)}
        onSaved={(id) => {
          setEditing(null);
          void refresh();
          if (id) setOpenId(id);
        }}
      />
      <MoveForm value={move} data={data} onClose={() => setMove(null)} onSaved={() => {
        setMove(null);
        void refresh();
      }} />
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: "warning" | "danger" }) {
  return (
    <div className={cn("rounded-2xl border px-4 py-3", tone === "danger" ? "border-danger/40 bg-danger-soft" : tone === "warning" ? "border-warning/40 bg-warning-soft" : "border-line bg-surface")}>
      <p className="text-[12px] font-medium text-ink-3">{label}</p>
      <p className="font-display text-2xl font-bold tabular-nums text-ink">{value}</p>
      {sub ? <p className="text-[11.5px] text-ink-3">{sub}</p> : null}
    </div>
  );
}

function NewWarehouse({ limit, used, onCreated }: { limit: number | null; used: number; onCreated: () => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const full = limit !== null && used >= limit;
  return (
    <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3">
      <Field label="Nueva bodega" className="min-w-[12rem] flex-1" hint={full ? `Tu plan incluye ${limit === 1 ? "1 bodega" : `${limit} bodegas`}.` : undefined}>
        <Input value={name} maxLength={60} disabled={full} placeholder="Ej.: Box 2, Bodega de farmacia" onChange={(e) => setName(e.target.value)} />
      </Field>
      <Button
        variant="secondary"
        icon={Plus}
        loading={busy}
        disabled={full || !name.trim()}
        onClick={async () => {
          setBusy(true);
          try {
            await send("/api/inventario/bodegas", "POST", { name });
            setName("");
            toast({ tone: "success", message: "Bodega creada." });
            onCreated();
          } catch (e) {
            toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo crear." });
          } finally {
            setBusy(false);
          }
        }}
      >
        Crear bodega
      </Button>
    </div>
  );
}

function ProductPanel({
  item,
  data,
  wName,
  onClose,
  onEdit,
  onMove,
  onArchived,
}: {
  item: Item | null;
  data: Overview;
  wName: (id: string) => string;
  onClose: () => void;
  onEdit: (i: Item) => void;
  onMove: (kind: MoveKind, productId: string) => void;
  onArchived: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [history, setHistory] = useState<Movement[] | null>(null);
  useEffect(() => {
    setHistory(null);
    if (!item) return;
    void fetch(`/api/inventario/movimientos?producto=${item.id}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setHistory(j?.ok ? j.items.slice(0, 10) : []))
      .catch(() => setHistory([]));
  }, [item]);

  return (
    <SidePanel
      open={Boolean(item)}
      onClose={onClose}
      title={item?.name ?? ""}
      description={item ? [item.sku, item.category, `se cuenta en ${item.unit}`].filter(Boolean).join(" · ") : undefined}
      footer={
        item && data.can.manage ? (
          <div className="flex w-full flex-wrap justify-between gap-2">
            <Button
              variant="ghost"
              icon={Trash2}
              onClick={async () => {
                if (!(await confirm({ title: `¿Archivar ${item.name}?`, message: "Deja de aparecer y no cuenta para el tope del plan. Su historial se conserva.", confirmLabel: "Archivar" }))) return;
                try {
                  await send(`/api/inventario/productos/${item.id}`, "DELETE");
                  toast({ tone: "success", message: "Producto archivado." });
                  onArchived();
                } catch (e) {
                  toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo archivar." });
                }
              }}
            >
              Archivar
            </Button>
            <Button variant="secondary" onClick={() => onEdit(item)}>
              Editar datos
            </Button>
          </div>
        ) : undefined
      }
    >
      {item ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between rounded-2xl bg-surface-2 px-4 py-3">
            <div>
              <p className="text-xs text-ink-3">Stock total</p>
              <p className="font-display text-2xl font-bold tabular-nums text-ink">{plural(item.total, item.unit)}</p>
              {item.minStock ? <p className="text-xs text-ink-3">Mínimo: {item.minStock}</p> : <p className="text-xs text-ink-3">Sin stock mínimo (no avisa en Tareas)</p>}
            </div>
            <LevelBadge item={item} />
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(["IN", "OUT", "ADJUST", "TRANSFER"] as MoveKind[])
              .filter((k) => (k === "OUT" ? data.can.consume : data.can.manage))
              .filter((k) => k !== "TRANSFER" || data.warehouses.length > 1)
              .map((k) => (
                <Button key={k} size="sm" variant={k === "IN" ? "primary" : "secondary"} icon={k === "IN" ? Plus : k === "OUT" ? Minus : k === "ADJUST" ? ClipboardCheck : ArrowLeftRight} onClick={() => onMove(k, item.id)}>
                  {MOVE_LABEL[k]}
                </Button>
              ))}
          </div>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-ink">Dónde está</h3>
            {item.lots.length === 0 ? (
              <p className="text-sm text-ink-3">Sin stock en ninguna bodega.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {item.lots.map((l) => (
                  <li key={`${l.warehouseId}-${l.lotCode}`} className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate text-ink">{wName(l.warehouseId)}</span>
                      {l.lotCode || l.expiresAt ? (
                        <span className="block truncate text-xs text-ink-3">
                          {l.lotCode ? `Lote ${l.lotCode}` : "Sin lote"}
                          {l.expiresAt ? ` · vence ${fmtDay(l.expiresAt)}` : ""}
                        </span>
                      ) : null}
                    </span>
                    <span className="flex items-center gap-2">
                      {l.expiry === "expired" ? <Badge tone="danger">Vencido</Badge> : l.expiry === "soon" ? <Badge tone="warning">Por vencer</Badge> : null}
                      <span className="font-semibold tabular-nums text-ink">{l.quantity}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {item.supplies.length ? (
            <section>
              <h3 className="mb-2 text-sm font-semibold text-ink">Lo usan</h3>
              <ul className="flex flex-col gap-1 text-sm text-ink-2">
                {item.supplies.map((s) => (
                  <li key={s.treatmentId}>
                    {s.treatmentName}: {plural(s.quantity, item.unit)} por sesión
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section>
            <h3 className="mb-2 text-sm font-semibold text-ink">Últimos movimientos</h3>
            {!history ? (
              <p className="text-sm text-ink-3">Cargando…</p>
            ) : history.length === 0 ? (
              <p className="text-sm text-ink-3">Sin movimientos todavía.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {history.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate text-ink-2">
                      {fmtWhen(m.createdAt)} · {m.label} · {m.warehouse}
                      {m.note ? ` · ${m.note}` : ""}
                    </span>
                    <span className={cn("shrink-0 font-semibold tabular-nums", m.quantity > 0 ? "text-success" : "text-danger")}>
                      {m.quantity > 0 ? "+" : "−"}
                      {Math.abs(m.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </SidePanel>
  );
}

function ProductForm({ value, units, onClose, onSaved }: { value: Partial<Item> | null; units: string[]; onClose: () => void; onSaved: (id: string | null) => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: "", sku: "", category: "", unit: "unidad", minStock: "0" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!value) return;
    setErr(null);
    setForm({ name: value.name ?? "", sku: value.sku ?? "", category: value.category ?? "", unit: value.unit ?? "unidad", minStock: String(value.minStock ?? 0) });
  }, [value]);
  const isNew = !value?.id;
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = { name: form.name, sku: form.sku || null, category: form.category || null, unit: form.unit, minStock: Number(form.minStock || 0) };
      const json = await send(isNew ? "/api/inventario/productos" : `/api/inventario/productos/${value!.id}`, isNew ? "POST" : "PATCH", body);
      toast({ tone: "success", message: isNew ? "Producto creado. Registra su entrada para cargar el stock." : "Producto guardado." });
      onSaved(json.item?.id ?? null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <SidePanel
      open={Boolean(value)}
      onClose={onClose}
      title={isNew ? "Nuevo producto" : "Editar producto"}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            {isNew ? "Crear producto" : "Guardar"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {err ? <Notice tone="err">{err}</Notice> : null}
        <Field label="Nombre">
          <Input value={form.name} maxLength={100} placeholder="Ej.: Guantes de nitrilo talla M" onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Código" optional>
            <Input value={form.sku} maxLength={40} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
          </Field>
          <Field label="Categoría" optional>
            <Input value={form.category} maxLength={40} placeholder="Ej.: Desechables" onChange={(e) => setForm({ ...form, category: e.target.value })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Se cuenta en">
            <Select value={form.unit} onChange={(v) => setForm({ ...form, unit: v })} options={units.map((u) => ({ value: u, label: u }))} />
          </Field>
          <Field label="Stock mínimo" hint="Con 0 no avisa.">
            <Input type="number" min={0} inputMode="numeric" value={form.minStock} onChange={(e) => setForm({ ...form, minStock: e.target.value })} />
          </Field>
        </div>
      </div>
    </SidePanel>
  );
}

function MoveForm({ value, data, onClose, onSaved }: { value: { kind: MoveKind; productId: string } | null; data: Overview; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [kind, setKind] = useState<MoveKind>("IN");
  const [f, setF] = useState({ productId: "", warehouseId: "", toWarehouseId: "", quantity: "", counted: "", unitCost: "", lotCode: "", expiresAt: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!value) return;
    setErr(null);
    setKind(value.kind);
    const w = data.warehouses[0]?.id ?? "";
    setF({ productId: value.productId, warehouseId: w, toWarehouseId: data.warehouses.find((x) => x.id !== w)?.id ?? "", quantity: "", counted: "", unitCost: "", lotCode: "", expiresAt: "", note: "" });
  }, [value, data.warehouses]);

  const product = data.items.find((i) => i.id === f.productId);
  const here = product?.lots.filter((l) => l.warehouseId === f.warehouseId) ?? [];
  const inHere = here.reduce((n, l) => n + l.quantity, 0);
  const kinds = (["IN", "OUT", "ADJUST", "TRANSFER"] as MoveKind[]).filter((k) => (k === "OUT" ? data.can.consume : data.can.manage)).filter((k) => k !== "TRANSFER" || data.warehouses.length > 1);

  const save = async () => {
    setBusy(true);
    setErr(null);
    const num = (v: string) => (v.trim() === "" ? NaN : Number(v));
    try {
      const base = { kind, productId: f.productId, warehouseId: f.warehouseId, note: f.note || undefined };
      const body =
        kind === "IN"
          ? { ...base, quantity: num(f.quantity), unitCost: f.unitCost ? num(f.unitCost) : null, lotCode: f.lotCode || undefined, expiresAt: f.expiresAt || null }
          : kind === "OUT"
            ? { ...base, quantity: num(f.quantity), lotCode: f.lotCode || null }
            : kind === "ADJUST"
              ? { ...base, counted: num(f.counted), lotCode: f.lotCode || undefined }
              : { ...base, quantity: num(f.quantity), toWarehouseId: f.toWarehouseId };
      if (Object.values(body).some((v) => typeof v === "number" && Number.isNaN(v))) throw new Error("Completa la cantidad.");
      await send("/api/inventario/movimientos", "POST", body);
      toast({ tone: "success", message: `${MOVE_LABEL[kind]} registrada.` });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No se pudo registrar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SidePanel
      open={Boolean(value)}
      onClose={onClose}
      title="Registrar movimiento"
      description={MOVE_HELP[kind]}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Registrar {MOVE_LABEL[kind].toLowerCase()}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Tipo de movimiento">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={cn("rounded-full border px-3 py-1.5 text-sm font-medium", kind === k ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-2 hover:text-ink")}
            >
              {MOVE_LABEL[k]}
            </button>
          ))}
        </div>
        {err ? <Notice tone="err">{err}</Notice> : null}
        <Field label="Producto">
          <Select value={f.productId} onChange={(v) => setF({ ...f, productId: v, lotCode: "" })} options={data.items.map((i) => ({ value: i.id, label: `${i.name} (${plural(i.total, i.unit)})` }))} />
        </Field>
        <Field label={kind === "TRANSFER" ? "Desde la bodega" : "Bodega"} hint={product ? `Aquí hay ${plural(inHere, product.unit)}.` : undefined}>
          <Select value={f.warehouseId} onChange={(v) => setF({ ...f, warehouseId: v, lotCode: "" })} options={data.warehouses.map((w) => ({ value: w.id, label: w.name }))} />
        </Field>
        {kind === "TRANSFER" ? (
          <Field label="Hacia la bodega">
            <Select value={f.toWarehouseId} onChange={(v) => setF({ ...f, toWarehouseId: v })} options={data.warehouses.filter((w) => w.id !== f.warehouseId).map((w) => ({ value: w.id, label: w.name }))} />
          </Field>
        ) : null}
        {kind === "ADJUST" ? (
          <Field label="Lo que contaste" hint={`Registrado: ${here.find((l) => l.lotCode === f.lotCode.trim().toUpperCase())?.quantity ?? (f.lotCode ? 0 : inHere)}.`}>
            <Input type="number" min={0} inputMode="numeric" value={f.counted} onChange={(e) => setF({ ...f, counted: e.target.value })} />
          </Field>
        ) : (
          <Field label="Cantidad">
            <Input type="number" min={1} inputMode="numeric" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} />
          </Field>
        )}
        {data.limits.lots && (kind === "IN" || kind === "ADJUST") ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Lote" optional>
              <Input value={f.lotCode} maxLength={40} onChange={(e) => setF({ ...f, lotCode: e.target.value })} />
            </Field>
            {kind === "IN" ? (
              <Field label="Vence" optional>
                <Input type="date" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} />
              </Field>
            ) : null}
          </div>
        ) : null}
        {data.limits.lots && kind === "OUT" && here.some((l) => l.lotCode) ? (
          <Field label="Lote" hint="Sin elegir, sale primero lo que vence antes. Para dar de baja algo vencido, elige su lote.">
            <Select
              value={f.lotCode}
              onChange={(v) => setF({ ...f, lotCode: v })}
              options={[{ value: "", label: "El que vence antes" }, ...here.map((l) => ({ value: l.lotCode, label: `${l.lotCode || "Sin lote"} · ${l.quantity}${l.expiresAt ? ` · vence ${fmtDay(l.expiresAt)}` : ""}${l.expiry === "expired" ? " (vencido)" : ""}` }))]}
            />
          </Field>
        ) : null}
        {kind === "IN" ? (
          <Field label="Costo por unidad" optional hint="En pesos, sin puntos.">
            <Input type="number" min={0} inputMode="numeric" value={f.unitCost} onChange={(e) => setF({ ...f, unitCost: e.target.value })} />
          </Field>
        ) : null}
        <Field label={kind === "ADJUST" ? "Motivo" : "Nota"} optional={kind !== "ADJUST"}>
          <Input value={f.note} maxLength={200} placeholder={kind === "ADJUST" ? "Ej.: conteo de fin de mes" : kind === "IN" ? "Ej.: factura 1234 de Proveedor" : "Ej.: uso en box 2"} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </SidePanel>
  );
}

function TreatmentSupplies({ data, treatments, onChanged }: { data: Overview; treatments: TreatmentRow[] | null; onChanged: () => Promise<void> | void }) {
  const toast = useToast();
  const [editId, setEditId] = useState<string | null>(null);
  const [lines, setLines] = useState<{ productId: string; quantity: string }[]>([]);
  const [consumeId, setConsumeId] = useState<string | null>(null);
  const [consume, setConsume] = useState({ warehouseId: "", sessions: "1" });
  const [busy, setBusy] = useState(false);

  if (!treatments) return <Loading />;
  if (!treatments.length) return <Card><EmptyState title="Sin tratamientos" description="Crea tratamientos en Configuración › Tratamientos para asignarles insumos." /></Card>;

  return (
    <Card>
      <p className="mb-3 text-sm text-ink-2">
        <AlertTriangle className="mr-1 inline h-4 w-4 text-ink-3" aria-hidden />
        Indica qué insumos usa cada tratamiento por sesión y descuéntalos de una vez después de atender.
      </p>
      <ul className="divide-y divide-line">
        {treatments.map((t) => (
          <li key={t.id} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink">{t.name}</span>
                <span className="block text-xs text-ink-3">{t.supplies.length ? t.supplies.map((s) => `${s.name} × ${s.quantity}`).join(" · ") : "Sin insumos asignados"}</span>
              </span>
              <span className="flex gap-2">
                {data.can.consume && t.supplies.length ? (
                  <Button size="sm" variant="secondary" icon={Minus} onClick={() => {
                    setConsumeId(t.id);
                    setConsume({ warehouseId: data.warehouses[0]?.id ?? "", sessions: "1" });
                  }}>
                    Descontar
                  </Button>
                ) : null}
                {data.can.manage ? (
                  <Button size="sm" variant="ghost" onClick={() => {
                    setEditId(t.id);
                    setLines(t.supplies.map((s) => ({ productId: s.productId, quantity: String(s.quantity) })));
                  }}>
                    Editar insumos
                  </Button>
                ) : null}
              </span>
            </div>

            {editId === t.id ? (
              <div className="mt-3 flex flex-col gap-2 rounded-2xl border border-line p-3">
                {lines.map((l, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <Select value={l.productId} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, productId: v } : x)))} options={data.items.map((p) => ({ value: p.id, label: `${p.name} (${p.unit})` }))} />
                    </div>
                    <Input aria-label="Cantidad por sesión" className="w-24" type="number" min={1} value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
                    <Button size="sm" variant="ghost" icon={Trash2} aria-label="Quitar insumo" onClick={() => setLines(lines.filter((_, j) => j !== i))} />
                  </div>
                ))}
                <div className="flex flex-wrap justify-between gap-2">
                  <Button size="sm" variant="ghost" icon={Plus} disabled={!data.items.length} onClick={() => setLines([...lines, { productId: data.items.find((p) => !lines.some((l) => l.productId === p.id))?.id ?? data.items[0].id, quantity: "1" }])}>
                    Agregar insumo
                  </Button>
                  <span className="flex gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setEditId(null)}>
                      Cancelar
                    </Button>
                    <Button
                      size="sm"
                      loading={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await send(`/api/inventario/tratamientos/${t.id}`, "PUT", { supplies: lines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })) });
                          toast({ tone: "success", message: "Insumos guardados." });
                          setEditId(null);
                          await onChanged();
                        } catch (e) {
                          toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo guardar." });
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Guardar
                    </Button>
                  </span>
                </div>
              </div>
            ) : null}

            {consumeId === t.id ? (
              <div className="mt-3 flex flex-wrap items-end gap-2 rounded-2xl border border-line p-3">
                <Field label="Desde la bodega" className="min-w-[10rem] flex-1">
                  <Select value={consume.warehouseId} onChange={(v) => setConsume({ ...consume, warehouseId: v })} options={data.warehouses.map((w) => ({ value: w.id, label: w.name }))} />
                </Field>
                <Field label="Sesiones" className="w-28">
                  <Input type="number" min={1} max={50} value={consume.sessions} onChange={(e) => setConsume({ ...consume, sessions: e.target.value })} />
                </Field>
                <Button size="sm" variant="ghost" onClick={() => setConsumeId(null)}>
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  loading={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await send("/api/inventario/movimientos", "POST", { kind: "TREATMENT", treatmentId: t.id, warehouseId: consume.warehouseId, sessions: Number(consume.sessions) });
                      toast({ tone: "success", message: `Insumos de ${t.name} descontados.` });
                      setConsumeId(null);
                      await onChanged();
                    } catch (e) {
                      toast({ tone: "error", message: e instanceof Error ? e.message : "No se pudo descontar." });
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Descontar insumos
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
