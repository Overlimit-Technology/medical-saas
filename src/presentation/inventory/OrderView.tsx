"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, Mail, MessageCircle, PackageCheck, Plus } from "lucide-react";
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, SidePanel, formatCLP, useToast } from "@/presentation/ui";
import { Loading } from "@/presentation/ui/zs";
import { useConfirm } from "@/presentation/common/dialogs";
import { normalizePhone } from "@/lib/crm/contacts";
import { orderMessage } from "@/lib/inventory/monthly";
import { messageOf, plural, send } from "./api";

type Supplier = { id: string; name: string; phone: string | null; email: string | null };
type Product = { id: string; name: string; unit: string; total: number; text: string; level: "ok" | "low" | "out"; unitCost: number | null; coming: number; suggested: number; supplierId: string | null; reported: boolean };
type Line = { id: string; name: string; unit: string; tracking: "DAILY" | "CONTROLLED"; quantity: number; received: number | null; unitCost: number | null };
type Order = { id: string; supplier: string; status: "SENT" | "RECEIVED"; createdAt: string; receivedAt: string | null; lines: Line[] };
type Data = { clinic: string; lots: boolean; warehouses: { id: string; name: string }[]; suppliers: Supplier[]; products: Product[]; orders: Order[] };
type Channel = "WHATSAPP" | "EMAIL" | "PDF";

const day = (iso: string) => new Date(iso).toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "America/Santiago" });

/** Pedido sugerido por proveedor: se ajusta, se manda y, cuando llega, «Llegó todo» suma el stock. */
export default function OrderView({ onChanged }: { onChanged: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [receiving, setReceiving] = useState<Order | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const j = await fetch("/api/inventario/pedidos", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (!j?.ok) return setFailed(true);
    setData(j);
    setQty({});
    setAdded([]);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => {
    if (!data) return [];
    const wanted = data.products.filter((p) => p.suggested > 0 || added.includes(p.id));
    const ids = Array.from(new Set(wanted.map((p) => p.supplierId)));
    return ids
      .map((id) => ({ supplier: data.suppliers.find((s) => s.id === id) ?? null, products: wanted.filter((p) => p.supplierId === id) }))
      .sort((a, b) => Number(!a.supplier) - Number(!b.supplier) || (a.supplier?.name ?? "").localeCompare(b.supplier?.name ?? "", "es"));
  }, [data, added]);

  if (failed) return <Card><ErrorState title="No pudimos cargar el pedido" onRetry={() => void load()} /></Card>;
  if (!data) return <Loading />;

  const amount = (p: Product) => Math.max(0, Math.trunc(Number(qty[p.id] ?? Math.max(1, p.suggested)) || 0));
  const place = async (supplier: Supplier | null, products: Product[], channel: Channel) => {
    const lines = products.filter((p) => amount(p) > 0);
    if (!lines.length) return toast({ tone: "error", message: "Todas las cantidades están en 0." });
    const text = orderMessage(data.clinic, lines.map((p) => ({ name: p.name, unit: p.unit, quantity: amount(p) })));
    const phone = normalizePhone(supplier?.phone);
    // La ventana se abre con el clic: si se espera al servidor, el navegador la bloquea.
    const tab = channel === "WHATSAPP" ? window.open("", "_blank") : null;
    setBusy(`${supplier?.id}${channel}`);
    try {
      const { item } = await send("/api/inventario/pedidos", "POST", { supplierId: supplier?.id ?? null, channel, lines: lines.map((p) => ({ productId: p.id, quantity: amount(p) })) });
      if (channel === "WHATSAPP") {
        const url = `https://wa.me/${(phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
        if (tab) {
          tab.opener = null;
          tab.location.href = url;
        } else window.location.assign(url);
      } else if (channel === "EMAIL") window.location.href = `mailto:${supplier?.email ?? ""}?subject=${encodeURIComponent(`Pedido de ${data.clinic}`)}&body=${encodeURIComponent(text)}`;
      else window.location.assign(`/api/inventario/pedidos/${item.id}/pdf`);
      toast({ tone: "success", message: channel === "PDF" ? "Pedido guardado como «en camino»." : "Revisa el mensaje y envíalo. El pedido quedó «en camino»." });
      await load();
      onChanged();
    } catch (e) {
      tab?.close();
      toast({ tone: "error", message: messageOf(e, "No se pudo guardar el pedido.") });
    } finally {
      setBusy(null);
    }
  };
  const open = data.orders.filter((o) => o.status === "SENT");
  const past = data.orders.filter((o) => o.status === "RECEIVED").slice(0, 5);
  const others = data.products.filter((p) => p.suggested === 0 && !added.includes(p.id));

  return (
    <div className="flex flex-col gap-5">
      {open.length ? (
        <Card>
          <h2 className="font-display text-lg font-bold text-ink">En camino</h2>
          <ul className="mt-2 divide-y divide-line">
            {open.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="min-w-[12rem] flex-1">
                  <span className="block text-sm font-semibold text-ink">{o.supplier} · {day(o.createdAt)}</span>
                  <span className="block text-sm text-ink-2">{o.lines.map((l) => `${l.name} (${l.quantity})`).join(", ")}</span>
                </span>
                <span className="flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      if (!(await confirm({ title: "¿Anular este pedido?", message: "Deja de contar como «en camino». Si ya lo mandaste, avísale también al proveedor.", confirmLabel: "Anular pedido" }))) return;
                      try {
                        await send(`/api/inventario/pedidos/${o.id}`, "DELETE");
                        await load();
                        onChanged();
                      } catch (e) {
                        toast({ tone: "error", message: messageOf(e, "No se pudo anular.") });
                      }
                    }}
                  >
                    Anular
                  </Button>
                  <Button size="sm" icon={PackageCheck} onClick={() => setReceiving(o)}>Ya llegó</Button>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {groups.length === 0 ? (
        <Card><EmptyState title="No hace falta pedir nada" description="Con lo que hay, alcanza hasta el próximo mes. Si quieres, agrega algo igual." /></Card>
      ) : (
        groups.map(({ supplier, products }) => {
          const total = products.reduce((a, p) => a + amount(p) * (p.unitCost ?? 0), 0);
          const key = supplier?.id;
          return (
            <Card key={key ?? "sin"}>
              <h2 className="font-display text-lg font-bold text-ink">{supplier?.name ?? "Sin proveedor"}</h2>
              {!supplier ? <p className="text-sm text-ink-2">Elige el proveedor en cada insumo («Editar datos») y el pedido se arma con su teléfono.</p> : null}
              <ul className="mt-2 divide-y divide-line">
                {products.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">{p.name}{p.reported ? <Badge tone="warning">Avisaron que se acaba</Badge> : null}</span>
                      <span className="block text-xs text-ink-2">Hay {plural(p.total, p.unit)} · {p.text}{p.coming ? ` · ${p.coming} en camino` : ""}</span>
                    </span>
                    <span className="flex items-center gap-2 text-sm text-ink-2">
                      <span className="w-20 shrink-0"><Input type="number" min={0} inputMode="numeric" className="text-center" aria-label={`Cuánto pedir de ${p.name}`} value={qty[p.id] ?? String(Math.max(1, p.suggested))} onChange={(e) => setQty({ ...qty, [p.id]: e.target.value })} /></span>
                      <span className="w-14 max-sm:hidden">{p.unit}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-ink-2">{total ? <>Aprox. <strong className="text-ink">{formatCLP(total)}</strong>, con los últimos precios</> : "Sin precios anteriores para calcular el total"}</p>
                <span className="flex flex-wrap gap-2">
                  <Button size="sm" icon={MessageCircle} loading={busy === `${key}WHATSAPP`} onClick={() => void place(supplier, products, "WHATSAPP")}>Pedir por WhatsApp</Button>
                  <Button size="sm" variant="secondary" icon={Mail} loading={busy === `${key}EMAIL`} onClick={() => void place(supplier, products, "EMAIL")}>Correo</Button>
                  <Button size="sm" variant="secondary" icon={FileText} loading={busy === `${key}PDF`} onClick={() => void place(supplier, products, "PDF")}>PDF</Button>
                </span>
              </div>
            </Card>
          );
        })
      )}
      {others.length ? (
        <div className="flex max-w-md items-center gap-2">
          <Plus className="h-4 w-4 shrink-0 text-ink-2" aria-hidden />
          <div className="flex-1"><Select ariaLabel="Agregar otro insumo al pedido" value="" onChange={(v) => v && setAdded([...added, v])} options={[{ value: "", label: "Agregar otro insumo al pedido" }, ...others.map((p) => ({ value: p.id, label: p.name }))]} /></div>
        </div>
      ) : null}
      {past.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-ink">Últimos pedidos recibidos</summary>
          <ul className="mt-2 divide-y divide-line">{past.map((o) => <li key={o.id} className="py-2 text-ink-2"><strong className="text-ink">{o.supplier}</strong> · llegó el {day(o.receivedAt ?? o.createdAt)} · {o.lines.map((l) => `${l.name} (${l.received ?? 0})`).join(", ")}</li>)}</ul>
        </details>
      ) : null}
      <ReceivePanel order={receiving} data={data} onClose={() => setReceiving(null)} onDone={() => { setReceiving(null); void load(); onChanged(); }} />
    </div>
  );
}

function ReceivePanel({ order, data, onClose, onDone }: { order: Order | null; data: Data; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<Record<string, { received: string; unitCost: string; lotCode: string; expiresAt: string }>>({});
  const [warehouseId, setWarehouseId] = useState("");
  const [expense, setExpense] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!order) return;
    setRows(Object.fromEntries(order.lines.map((l) => [l.id, { received: String(l.quantity), unitCost: l.unitCost ? String(l.unitCost) : "", lotCode: "", expiresAt: "" }])));
    setWarehouseId(data.warehouses[0]?.id ?? "");
    setExpense(true);
  }, [order, data.warehouses]);
  const set = (id: string, k: string, v: string) => setRows({ ...rows, [id]: { ...rows[id], [k]: v } });
  const total = order ? order.lines.reduce((a, l) => a + (Number(rows[l.id]?.received) || 0) * (Number(rows[l.id]?.unitCost) || 0), 0) : 0;
  const complete = order?.lines.every((l) => Number(rows[l.id]?.received) === l.quantity);
  const save = async () => {
    if (!order) return;
    setBusy(true);
    try {
      const r = await send(`/api/inventario/pedidos/${order.id}`, "POST", {
        warehouseId,
        expense,
        lines: order.lines.map((l) => ({ id: l.id, received: Number(rows[l.id].received || 0), unitCost: rows[l.id].unitCost ? Number(rows[l.id].unitCost) : null, lotCode: rows[l.id].lotCode || undefined, expiresAt: rows[l.id].expiresAt || null })),
      });
      toast({ tone: "success", message: r.result.expenseId ? "Listo: sumamos el stock y dejamos el gasto por pagar en Caja." : "Listo: sumamos el stock." });
      onDone();
    } catch (e) {
      toast({ tone: "error", message: messageOf(e, "No se pudo recibir.") });
    } finally {
      setBusy(false);
    }
  };
  return (
    <SidePanel open={Boolean(order)} onClose={onClose} title={order ? (order.supplier === "Sin proveedor" ? "Llegó el pedido" : `Llegó el pedido de ${order.supplier}`) : ""} description="Si llegó menos, corrige la cantidad." footer={<Button className="w-full" loading={busy} onClick={() => void save()}>{complete ? "Llegó todo" : "Guardar lo que llegó"}</Button>}>
      {order ? (
        <div className="flex flex-col gap-4">
          {order.lines.map((l) => (
            <fieldset key={l.id} className="rounded-2xl border border-line p-3">
              <legend className="px-1 text-sm font-semibold text-ink">{l.name}</legend>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Llegaron" hint={`Pediste ${l.quantity}`}><Input type="number" min={0} inputMode="numeric" value={rows[l.id]?.received ?? ""} onChange={(e) => set(l.id, "received", e.target.value)} /></Field>
                <Field label={`Precio por ${l.unit}`} optional><Input type="number" min={0} inputMode="numeric" placeholder="$" value={rows[l.id]?.unitCost ?? ""} onChange={(e) => set(l.id, "unitCost", e.target.value)} /></Field>
                {data.lots && l.tracking === "CONTROLLED" ? (
                  <>
                    <Field label="Lote"><Input value={rows[l.id]?.lotCode ?? ""} maxLength={40} onChange={(e) => set(l.id, "lotCode", e.target.value)} /></Field>
                    <Field label="Vence"><Input type="date" value={rows[l.id]?.expiresAt ?? ""} onChange={(e) => set(l.id, "expiresAt", e.target.value)} /></Field>
                  </>
                ) : null}
              </div>
            </fieldset>
          ))}
          {data.warehouses.length > 1 ? <Field label="¿Dónde se guarda?"><Select value={warehouseId} onChange={setWarehouseId} options={data.warehouses.map((w) => ({ value: w.id, label: w.name }))} /></Field> : null}
          <label className="flex items-start gap-2 text-sm text-ink">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-accent" checked={expense} onChange={(e) => setExpense(e.target.checked)} />
            <span>Dejar el gasto por pagar{total ? <> por <strong>{formatCLP(total)}</strong></> : " (escribe los precios)"}</span>
          </label>
        </div>
      ) : null}
    </SidePanel>
  );
}
