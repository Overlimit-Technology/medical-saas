"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, Minus, Plus } from "lucide-react";
import { Button, Card, EmptyState, ErrorState, useToast } from "@/presentation/ui";
import { Loading } from "@/presentation/ui/zs";
import { messageOf, plural, send } from "./api";

type Step = { productId: string; name: string; unit: string; warehouseId: string; warehouse: string | null; registered: number; counted: number | null; used: number | null };
type Data = { month: string; label: string; done: boolean; due: boolean; steps: Step[] };

/** Conteo del mes, un insumo a la vez y pensado para el celular. Cada respuesta queda guardada: se puede salir y seguir después. */
export default function CountFlow({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const j = await fetch("/api/inventario/conteo", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (!j?.ok) return setFailed(true);
    setData(j);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (failed) return <Card><ErrorState title="No pudimos cargar el conteo" onRetry={() => void load()} /></Card>;
  if (!data) return <Loading />;
  if (!data.steps.length) return <Card><EmptyState title="Nada que contar todavía" description="Agrega insumos «Del día a día», como guantes o alcohol, y aquí los cuentas una vez al mes." /></Card>;

  const ready = data.steps.filter((s) => s.counted !== null).length;
  const go = (i: number) => {
    const s = data.steps[i];
    setAt(i);
    setValue(String(s.counted ?? s.registered));
  };
  const start = () => go(Math.max(0, data.steps.findIndex((s) => s.counted === null)));

  if (at === null || at >= data.steps.length) {
    const all = ready === data.steps.length;
    return (
      <Card>
        <h2 className="font-display text-xl font-bold text-ink">Conteo de {data.label}</h2>
        <p className="mt-1 text-sm text-ink-2">
          {data.done ? "Listo por este mes. Si algo cambió, puedes corregirlo." : `Te preguntamos cuánto queda de cada insumo. Llevas ${ready} de ${data.steps.length}. Puedes parar y seguir después.`}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {!all ? <Button onClick={start}>{ready ? "Seguir contando" : "Empezar a contar"}</Button> : null}
          {all && !data.done ? (
            <Button
              icon={CheckCircle2}
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await send("/api/inventario/conteo", "POST", { finish: true });
                  toast({ tone: "success", message: "Conteo terminado. Este es el pedido que te sugerimos." });
                  onDone();
                } catch (e) {
                  toast({ tone: "error", message: messageOf(e, "No se pudo terminar.") });
                } finally {
                  setBusy(false);
                }
              }}
            >
              Terminar y ver qué pedir
            </Button>
          ) : null}
        </div>
        {ready ? (
          <ul className="mt-4 divide-y divide-line">
            {data.steps.map((s, i) => (
              <li key={`${s.productId}${s.warehouseId}`} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-ink">{s.name}</span>
                  <span className="block text-xs text-ink-2">{[s.warehouse, s.counted === null ? "Falta contar" : `Quedan ${plural(s.counted, s.unit)}${s.used ? ` · se usaron ${s.used}` : ""}`].filter(Boolean).join(" · ")}</span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => go(i)}>{s.counted === null ? "Contar" : "Corregir"}</Button>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
    );
  }

  const s = data.steps[at];
  const n = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(n) && n >= 0;
  const step = (d: number) => setValue(String(Math.max(0, (valid ? n : 0) + d)));
  const save = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      const { result } = await send("/api/inventario/conteo", "POST", { productId: s.productId, warehouseId: s.warehouseId, counted: n });
      const steps = data.steps.map((x, i) => (i === at ? { ...x, counted: n, registered: n, used: result.used as number } : x));
      setData({ ...data, steps });
      const next = steps.findIndex((x, i) => i > at && x.counted === null);
      const any = next >= 0 ? next : steps.findIndex((x) => x.counted === null);
      if (any < 0) setAt(null);
      else {
        setAt(any);
        setValue(String(steps[any].registered));
      }
    } catch (e) {
      toast({ tone: "error", message: messageOf(e, "No se pudo guardar.") });
    } finally {
      setBusy(false);
    }
  };
  const round = "grid h-16 w-16 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink transition hover:border-accent active:scale-95";
  return (
    <Card className="mx-auto w-full max-w-md">
      <div className="flex items-center justify-between text-sm text-ink-2">
        <button type="button" onClick={() => setAt(null)} className="inline-flex items-center gap-1 font-medium hover:text-ink"><ArrowLeft className="h-4 w-4" aria-hidden /> Pausar</button>
        <span>{ready} de {data.steps.length}</span>
      </div>
      <div aria-hidden className="mt-3 h-1.5 rounded-full bg-surface-2"><div className="h-1.5 rounded-full bg-accent transition-[width]" style={{ width: `${(ready / data.steps.length) * 100}%` }} /></div>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="flex flex-col items-center gap-5 py-8 text-center">
        <label htmlFor="contado" className="font-display text-2xl font-bold leading-tight text-ink">
          ¿Cuánto queda de {s.name}?
          <span className="mt-1 block font-sans text-sm font-normal text-ink-2">{["Se cuenta por " + s.unit, s.warehouse].filter(Boolean).join(" · ")}</span>
        </label>
        <div className="flex items-center gap-4">
          <button type="button" aria-label="Uno menos" onClick={() => step(-1)} className={round}><Minus className="h-6 w-6" /></button>
          <input id="contado" type="number" min={0} inputMode="numeric" value={value} onFocus={(e) => e.target.select()} onChange={(e) => setValue(e.target.value)} className="w-28 rounded-2xl border border-line bg-surface py-2 text-center font-display text-4xl font-bold tabular-nums text-ink" />
          <button type="button" aria-label="Uno más" onClick={() => step(1)} className={round}><Plus className="h-6 w-6" /></button>
        </div>
        <p className="text-sm text-ink-2">Según Zensya había {plural(s.registered, s.unit)}.</p>
        <Button type="submit" loading={busy} disabled={!valid} className="w-full">Siguiente</Button>
      </form>
    </Card>
  );
}
