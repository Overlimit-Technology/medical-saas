"use client";

import { useEffect, useState } from "react";
import { Check, Search } from "lucide-react";
import { Button, EmptyState, Input, SidePanel, useToast } from "@/presentation/ui";
import { Loading, Notice } from "@/presentation/ui/zs";
import { LOW_STOCK_EVENT, messageOf, send } from "./api";

type Item = { id: string; name: string; reported: boolean };

/** «Se está acabando»: cualquiera del equipo avisa en dos toques. Le llega a la persona encargada del inventario. */
export default function LowStockPanel() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const show = () => {
      setQ("");
      setItems(null);
      setError(null);
      setOpen(true);
      fetch("/api/inventario/avisos", { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => (j?.ok ? setItems(j.items) : setError(j?.error ?? "No se pudo cargar la lista.")))
        .catch(() => setError("No se pudo cargar la lista."));
    };
    window.addEventListener(LOW_STOCK_EVENT, show);
    return () => window.removeEventListener(LOW_STOCK_EVENT, show);
  }, []);

  const report = async (i: Item) => {
    setBusy(i.id);
    try {
      const r = await send("/api/inventario/avisos", "POST", { productId: i.id });
      toast({ tone: "success", message: r.already ? `Ya habían avisado de ${i.name}.` : `Listo: avisamos que se acaba ${i.name}.` });
      setItems((x) => x?.map((y) => (y.id === i.id ? { ...y, reported: true } : y)) ?? null);
    } catch (e) {
      toast({ tone: "error", message: messageOf(e, "No se pudo avisar.") });
    } finally {
      setBusy(null);
    }
  };
  const clean = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const shown = (items ?? []).filter((i) => clean(i.name).includes(clean(q.trim())));

  return (
    <SidePanel open={open} onClose={() => setOpen(false)} title="¿Qué se está acabando?" description="Elige el insumo y le avisamos a quien hace los pedidos.">
      {error ? <Notice tone="err">{error}</Notice> : !items ? <Loading /> : items.length === 0 ? <EmptyState compact title="Todavía no hay insumos" description="Quien administra el inventario puede crear la lista." /> : (
        <div className="flex flex-col gap-3">
          <Input icon={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Guantes, alcohol, gasa…" aria-label="Buscar insumo" />
          <ul className="divide-y divide-line">
            {shown.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-sm font-medium text-ink">{i.name}</span>
                {i.reported ? <span className="inline-flex items-center gap-1 text-sm text-ink-2"><Check className="h-4 w-4" aria-hidden /> Avisado</span> : <Button size="sm" variant="secondary" loading={busy === i.id} onClick={() => void report(i)}>Se acaba</Button>}
              </li>
            ))}
          </ul>
          {shown.length === 0 ? <p className="py-4 text-center text-sm text-ink-2">No está en la lista. Pídele a quien administra el inventario que lo agregue.</p> : null}
        </div>
      )}
    </SidePanel>
  );
}
