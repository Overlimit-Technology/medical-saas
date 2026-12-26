"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowLeftRight, ClipboardCheck, History, ListChecks, Minus, Package, PackagePlus, Plus, Search, ShoppingCart, Stethoscope, Trash2, UserCog, Warehouse } from "lucide-react";
import { Badge, Button, Card, EmptyState, Field, Input, Select, SidePanel, cn, formatCLP } from "@/presentation/ui";
import { Loading, Notice, PageHead, Segmented } from "@/presentation/ui/zs";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { MoreMenu } from "@/presentation/ui/MoreMenu";
import { TRACKING_HELP, TRACKING_LABEL, type SupplyState, type Tracking } from "@/lib/inventory/monthly";
import { plural, send } from "./api";
import CountFlow from "./CountFlow";
import OrderView from "./OrderView";
import { InventorySettings, StarterPanel } from "./SetupPanels";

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
  tracking: Tracking;
  supplierId: string | null;
  state: SupplyState | null;
  unitCost: number | null;
  reported: boolean;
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
  suppliers: { id: string; name: string }[];
  isAdmin: boolean;
  limits: { plan: string; warehouses: number | null; products: number | null; lots: boolean };
  can: { manage: boolean; consume: boolean; view: boolean };
  units: string[];
};
type Movement = { id: string; patient: string | null; kind: string; label: string; quantity: number; lotCode: string | null; unitCost: number | null; note: string | null; createdAt: string; product: string; unit: string; warehouse: string; actor: string };
type TreatmentRow = { id: string; name: string; supplies: { productId: string; name: string; unit: string; quantity: number }[] };

type Tab = "stock" | "contar" | "pedido" | "movimientos" | "tratamientos" | "bodegas";
type MoveKind = "IN" | "OUT" | "ADJUST" | "TRANSFER";

const MOVE_LABEL: Record<MoveKind, string> = { IN: "Entró", OUT: "Salió", ADJUST: "Corregir cantidad", TRANSFER: "Cambiar de bodega" };
const MOVE_HELP: Record<MoveKind, string> = {
  IN: "Compra o reposición: suma a lo que hay.",
  OUT: "Uso, venta o pérdida: resta de lo que hay. Sale primero lo que vence antes.",
  ADJUST: "Deja la cantidad en lo que realmente hay y guarda el motivo.",
  TRANSFER: "Mueve insumos de una bodega a otra.",
};

const fmtDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtWhen = (iso: string) => new Date(iso).toLocaleString("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });

const isLow = (i: Item) => i.level !== "ok" || i.state?.level === "low" || i.reported;

function LevelBadge({ item }: { item: Item }) {
  if (item.level === "out") return <Badge tone="danger">Agotado</Badge>;
  if (item.level === "low") return <Badge tone="warning">Se acaba</Badge>;
  if (item.reported) return <Badge tone="warning">Avisaron que se acaba</Badge>;
  if (item.state?.level === "low") return <Badge tone="warning">Se acaba</Badge>;
  return <Badge tone="success">Bien</Badge>;
}

export default function InventoryScreen() {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("stock");
  const [starting, setStarting] = useState(false);
  const [settings, setSettings] = useState(false);
  // Los avisos y las tareas abren directo el pedido o el conteo.
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("ver");
    if (v === "pedido" || v === "contar") setTab(v);
  }, []);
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
      if (filter === "bajo") return isLow(i);
      if (filter === "vence") return i.expiredQty > 0 || i.soonQty > 0;
      return true;
    });
  }, [data, q, filter]);

  if (error && !data) return <Notice tone="err">{error}</Notice>;
  if (!data) return <Loading />;

  const low = data.items.filter(isLow).length;
  const expiring = data.items.filter((i) => i.expiredQty > 0 || i.soonQty > 0).length;
  const value = data.items.reduce((a, i) => a + i.total * (i.unitCost ?? 0), 0);
  const unpriced = data.items.filter((i) => i.total > 0 && !i.unitCost).length;
  // Bodegas y lotes solo se muestran si la clínica los usa.
  const usesLots = data.items.some((i) => i.lots.some((l) => l.lotCode || l.expiresAt));
  const main = tab === "stock" || tab === "contar" || tab === "pedido";
  const opened = openId ? data.items.find((i) => i.id === openId) ?? null : null;
  const wName = (id: string) => data.warehouses.find((w) => w.id === id)?.name ?? "Bodega";

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        title="Inventario"
        accent="de la sede"
        lead="Cuenta una vez al mes. Zensya calcula cuánto se gasta, avisa lo que se acaba y arma el pedido."
        actions={
          data.can.manage ? (
            <div className="flex flex-wrap gap-2">
              <MoreMenu
                label="Más"
                items={[
                  { label: "Agregar de la lista", description: "Guantes, alcohol, gasa y otros comunes", icon: ListChecks, onClick: () => setStarting(true) },
                  { label: "Quién se encarga", description: "Quién recibe los avisos y qué día se cuenta", icon: UserCog, onClick: () => setSettings(true) },
                  { label: "Insumos por tratamiento", description: "Lo que se descuenta en cada atención", icon: Stethoscope, onClick: () => setTab("tratamientos") },
                  { label: "Historial", description: "Todo lo que entró y salió", icon: History, onClick: () => setTab("movimientos") },
                  { label: "Bodegas", description: "Si guardas insumos en más de un lugar", icon: Warehouse, onClick: () => setTab("bodegas") },
                ]}
              />
              <Button icon={PackagePlus} onClick={() => setEditing({ unit: "unidad", minStock: 0, tracking: "DAILY" })}>
                Nuevo insumo
              </Button>
            </div>
          ) : null
        }
      />

      {error ? <Notice tone="err">{error}</Notice> : null}

      {main && data.can.manage ? (
        <Segmented<Tab>
          label="Vista del inventario"
          value={tab}
          onChange={setTab}
          items={[
            { id: "stock", label: "Lo que hay", icon: Package },
            { id: "contar", label: "Contar", icon: ClipboardCheck },
            { id: "pedido", label: "Pedir", icon: ShoppingCart, count: low || undefined },
          ]}
        />
      ) : !main && data.can.manage ? (
        <button type="button" onClick={() => setTab("stock")} className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-accent-strong hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Volver a Inventario
        </button>
      ) : (
        <Segmented<Tab> label="Vista del inventario" value={tab} onChange={setTab} items={[{ id: "stock", label: "Lo que hay", icon: Package }, { id: "tratamientos", label: "Insumos por tratamiento", icon: Stethoscope }]} />
      )}

      {tab === "contar" ? <CountFlow onDone={() => { setTab("pedido"); void load(); }} /> : null}
      {tab === "pedido" ? <OrderView onChanged={() => void load()} /> : null}

      {tab === "stock" && data.items.length ? (
        <div className={cn("grid grid-cols-2 gap-2", usesLots ? "sm:grid-cols-4" : "sm:grid-cols-3")}>
          <Kpi label="Insumos" value={String(data.items.length)} sub={data.limits.products ? `de ${data.limits.products} en tu plan` : undefined} />
          <Kpi label="Se acaban" value={String(low)} tone={low ? "warning" : undefined} />
          <Kpi label="Valor de lo que hay" value={formatCLP(value)} sub={unpriced ? `${unpriced} sin precio` : undefined} />
          {usesLots ? <Kpi label="Por vencer o vencidos" value={String(expiring)} tone={expiring ? "warning" : undefined} /> : null}
        </div>
      ) : null}

      {tab === "stock" ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="min-w-[14rem] flex-1">
              <Input icon={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar insumo" aria-label="Buscar insumo" />
            </div>
            <div className="flex gap-1" role="group" aria-label="Filtrar">
              {(
                [
                  ["todos", "Todos"],
                  ["bajo", "Se acaban"],
                  ...(usesLots ? ([["vence", "Por vencer"]] as const) : []),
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
            <EmptyState
              title="Todavía no hay insumos"
              description={data.can.manage ? "Marca los que usan, cuenta cuánto hay y listo." : "Quien administra el inventario puede crear la lista."}
              action={data.can.manage ? <Button icon={ListChecks} onClick={() => setStarting(true)}>Elegir de la lista</Button> : undefined}
            />
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-3">Nada coincide con la búsqueda o el filtro.</p>
          ) : (
            <ul className="divide-y divide-line">
              {items.map((i) => (
                <li key={i.id}>
                  <button type="button" onClick={() => setOpenId(i.id)} className="flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left hover:bg-surface-2/50">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{i.name}</span>
                      <span className="block truncate text-xs text-ink-3">{[i.state?.text, i.tracking === "CONTROLLED" ? "Controlado" : null, i.category].filter(Boolean).join(" · ")}</span>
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
            <EmptyState title="Sin historial" description="Las entradas, salidas, ajustes y traslados quedan aquí, con quién y cuándo." />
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
                      {m.patient ? ` · ${m.patient}` : ""}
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
        suppliers={data.suppliers}
        onClose={() => setEditing(null)}
        onSaved={(id) => {
          setEditing(null);
          void refresh();
          if (id) setOpenId(id);
        }}
      />
      <StarterPanel open={starting} existing={data.items.map((i) => i.name)} onClose={() => setStarting(false)} onDone={() => {
        setStarting(false);
        setTab("contar");
        void load();
      }} />
      <InventorySettings open={settings} onClose={() => setSettings(false)} />
      <MoveForm value={move} data={data} onClose={() => setMove(null)} onSaved={() => {
        setMove(null);
        void refresh();
      }} />
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "warning" | "danger" }) {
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
              <p className="text-xs text-ink-3">Quedan</p>
              <p className="font-display text-2xl font-bold tabular-nums text-ink">{plural(item.total, item.unit)}</p>
              <p className="text-xs text-ink-2">{[item.state?.text, item.unitCost ? `vale ${formatCLP(item.total * item.unitCost)}` : null].filter(Boolean).join(" · ")}</p>
              <p className="text-xs text-ink-3">{TRACKING_LABEL[item.tracking]}{item.minStock ? ` · mínimo ${item.minStock}` : ""}</p>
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

function ProductForm({ value, units, suppliers, onClose, onSaved }: { value: Partial<Item> | null; units: string[]; suppliers: { id: string; name: string }[]; onClose: () => void; onSaved: (id: string | null) => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: "", sku: "", category: "", unit: "unidad", minStock: "0", tracking: "DAILY" as Tracking, supplierId: "" });
  const [fresh, setFresh] = useState({ name: "", phone: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!value) return;
    setErr(null);
    setForm({ name: value.name ?? "", sku: value.sku ?? "", category: value.category ?? "", unit: value.unit ?? "unidad", minStock: String(value.minStock ?? 0), tracking: value.tracking ?? "DAILY", supplierId: value.supplierId ?? "" });
    setFresh({ name: "", phone: "", email: "" });
  }, [value]);
  const isNew = !value?.id;
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (form.supplierId === "nuevo" && !fresh.name.trim()) throw new Error("Escribe el nombre del proveedor.");
      const supplierId = form.supplierId === "nuevo" ? (await send("/api/inventario/proveedores", "POST", fresh)).item.id : form.supplierId || null;
      const body = { tracking: form.tracking, supplierId, name: form.name, sku: form.sku || null, category: form.category || null, unit: form.unit, minStock: Number(form.minStock || 0) };
      const json = await send(isNew ? "/api/inventario/productos" : `/api/inventario/productos/${value!.id}`, isNew ? "POST" : "PATCH", body);
      toast({ tone: "success", message: isNew ? "Insumo creado. Cuéntalo para saber cuánto hay." : "Insumo guardado." });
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
      title={isNew ? "Nuevo insumo" : "Editar insumo"}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            {isNew ? "Crear insumo" : "Guardar"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {err ? <Notice tone="err">{err}</Notice> : null}
        <Field label="Nombre">
          <Input value={form.name} maxLength={100} placeholder="Ej.: Guantes de nitrilo talla M" onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <div role="radiogroup" aria-label="Cómo se controla" className="grid gap-2 sm:grid-cols-2">
          {(["DAILY", "CONTROLLED"] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={form.tracking === t} onClick={() => setForm({ ...form, tracking: t })} className={cn("rounded-2xl border p-3 text-left transition", form.tracking === t ? "border-accent bg-accent-soft" : "border-line hover:border-ink-3")}>
              <span className="block text-sm font-semibold text-ink">{TRACKING_LABEL[t]}</span>
              <span className="mt-0.5 block text-xs text-ink-2">{TRACKING_HELP[t]}</span>
            </button>
          ))}
        </div>
        <Field label="Proveedor" optional hint="Para armarle el pedido.">
          <Select value={form.supplierId} onChange={(v) => setForm({ ...form, supplierId: v })} options={[{ value: "", label: "Sin proveedor" }, ...suppliers.map((s) => ({ value: s.id, label: s.name })), { value: "nuevo", label: "Agregar proveedor nuevo" }]} />
        </Field>
        {form.supplierId === "nuevo" ? (
          <div className="grid gap-3 rounded-2xl border border-line p-3 sm:grid-cols-2">
            <Field label="Nombre del proveedor" className="sm:col-span-2"><Input value={fresh.name} maxLength={120} onChange={(e) => setFresh({ ...fresh, name: e.target.value })} /></Field>
            <Field label="WhatsApp" optional><Input type="tel" value={fresh.phone} maxLength={40} placeholder="+56 9 …" onChange={(e) => setFresh({ ...fresh, phone: e.target.value })} /></Field>
            <Field label="Correo" optional><Input type="email" value={fresh.email} maxLength={160} onChange={(e) => setFresh({ ...fresh, email: e.target.value })} /></Field>
          </div>
        ) : null}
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
          <Field label="Avisar cuando queden" hint="El primer mes. Después se calcula solo.">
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
      toast({ tone: "success", message: "Guardado." });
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
      title="Anotar un cambio"
      description={MOVE_HELP[kind]}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Guardar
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
        {data.warehouses.length > 1 ? <Field label={kind === "TRANSFER" ? "Desde la bodega" : "Bodega"} hint={product ? `Aquí hay ${plural(inHere, product.unit)}.` : undefined}>
          <Select value={f.warehouseId} onChange={(v) => setF({ ...f, warehouseId: v, lotCode: "" })} options={data.warehouses.map((w) => ({ value: w.id, label: w.name }))} />
        </Field> : null}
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
        {data.limits.lots && (product?.tracking === "CONTROLLED" || here.some((l) => l.lotCode)) && (kind === "IN" || kind === "ADJUST") ? (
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
  const [consume, setConsume] = useState<{ warehouseId: string; sessions: string; patient: { id: string; name: string } | null }>({ warehouseId: "", sessions: "1", patient: null });
  const [busy, setBusy] = useState(false);

  if (!treatments) return <Loading />;
  if (!treatments.length) return <Card><EmptyState title="Sin tratamientos" description="Crea tratamientos en Configuración › Tratamientos y precios para asignarles insumos." /></Card>;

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
                    setConsume({ warehouseId: data.warehouses[0]?.id ?? "", sessions: "1", patient: null });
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
                      <Select ariaLabel="Insumo que se usa" value={l.productId} onChange={(v) => setLines(lines.map((x, j) => (j === i ? { ...x, productId: v } : x)))} options={data.items.map((p) => ({ value: p.id, label: `${p.name} (${p.unit})` }))} />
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
                <PatientField value={consume.patient} onChange={(patient) => setConsume({ ...consume, patient })} />
                {data.warehouses.length > 1 ? <Field label="Desde la bodega" className="min-w-[10rem] flex-1">
                  <Select value={consume.warehouseId} onChange={(v) => setConsume({ ...consume, warehouseId: v })} options={data.warehouses.map((w) => ({ value: w.id, label: w.name }))} />
                </Field> : null}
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
                      await send("/api/inventario/movimientos", "POST", { kind: "TREATMENT", treatmentId: t.id, warehouseId: consume.warehouseId, sessions: Number(consume.sessions), patientId: consume.patient?.id ?? null });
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

/** A quién se le aplicó: así se sabe qué lote recibió cada paciente si un día hay que avisarle. */
function PatientField({ value, onChange }: { value: { id: string; name: string } | null; onChange: (p: { id: string; name: string } | null) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; firstName: string; lastName: string }[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) return setHits([]);
    let live = true;
    const t = window.setTimeout(async () => {
      const j = await fetch(`/api/patients?q=${encodeURIComponent(q.trim())}&pageSize=6`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
      if (live) setHits(j?.ok ? j.items : []);
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);
  if (value)
    return (
      <div className="flex min-w-[12rem] flex-1 items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-sm text-ink">
        {value.name}
        <button type="button" className="font-semibold text-accent-strong hover:underline" onClick={() => onChange(null)}>Cambiar</button>
      </div>
    );
  return (
    <div className="min-w-[12rem] flex-1">
      <Field label="Paciente" optional>
        <Input icon={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre o RUT" />
      </Field>
      {hits.length ? (
        <ul className="mt-1 divide-y divide-line rounded-xl border border-line">
          {hits.map((h) => (
            <li key={h.id}><button type="button" className="w-full px-3 py-2 text-left text-sm text-ink hover:bg-surface-2" onClick={() => { onChange({ id: h.id, name: `${h.firstName} ${h.lastName}`.trim() }); setQ(""); }}>{h.firstName} {h.lastName}</button></li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
