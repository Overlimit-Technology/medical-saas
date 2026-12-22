"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { crmArea, crmInput, Field } from "@/presentation/crm/ui";
import { btnClass, zs } from "@/presentation/ui/zs";

type Reply = { title: string; text: string };

/** Respuestas guardadas de la sede: las mismas que se usan con «/» en Conversaciones. */
export default function QuickRepliesCard() {
  const toast = useToast();
  const [items, setItems] = useState<Reply[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/chat-meta/quick-replies", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; items?: Reply[]; error?: string }) => (j.ok ? setItems(j.items ?? []) : setError(j.error ?? "No se pudieron cargar.")))
      .catch(() => setError("No se pudieron cargar."));
  }, []);

  const set = (i: number, patch: Partial<Reply>) => setItems((cur) => cur && cur.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  async function save() {
    if (!items) return;
    const clean = items.map((x) => ({ title: x.title.trim(), text: x.text.trim() })).filter((x) => x.title || x.text);
    if (clean.some((x) => !x.title || !x.text)) return toast({ tone: "error", message: "Cada respuesta necesita un nombre y un texto." });
    setBusy(true);
    try {
      const res = await fetch("/api/chat-meta/quick-replies", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: clean }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; items?: Reply[] } | null;
      if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudieron guardar.");
      setItems(j.items ?? clean);
      toast({ tone: "success", message: "Respuestas guardadas." });
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudieron guardar." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={zs.card} aria-labelledby="quick-replies">
      <h2 id="quick-replies" className="font-display text-[19px] font-bold text-slate-900">Textos listos para usar</h2>
      <p className="text-[13px] text-slate-500">En Conversaciones escribe «/» y el nombre: el texto aparece solo y lo revisas antes de enviar.</p>
      {error ? <p role="alert" className="mt-3 text-[13px] text-danger">{error}</p> : null}
      {!error && items === null ? <p className="mt-3 text-[13px] text-slate-500">Cargando…</p> : null}
      {items?.length === 0 ? <p className="mt-3 text-[13px] text-slate-500">Todavía no tienes. Ejemplo: «dirección» con la dirección de tu clínica y cómo llegar.</p> : null}
      <ul className="mt-3 flex flex-col gap-3">
        {items?.map((r, i) => (
          <li key={i} className="grid gap-2 rounded-[14px] border border-slate-200/70 bg-white p-3 md:grid-cols-[1fr_2fr_auto]">
            <Field label="Nombre"><input className={crmInput} value={r.title} maxLength={40} placeholder="horario" onChange={(e) => set(i, { title: e.target.value })} /></Field>
            <Field label="Texto"><textarea className={crmArea} rows={2} value={r.text} maxLength={1000} onChange={(e) => set(i, { text: e.target.value })} /></Field>
            <button type="button" aria-label={`Quitar ${r.title || "la respuesta"}`} onClick={() => setItems(items.filter((_, j) => j !== i))} className="grid h-9 w-9 place-items-center self-end rounded-full text-slate-500 hover:bg-red-50 hover:text-red-600">
              <Trash2 className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
      {items ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={items.length >= 40} onClick={() => setItems([...items, { title: "", text: "" }])} className={btnClass("quiet", "sm")}><Plus className="h-4 w-4" /> Agregar texto</button>
          <button type="button" disabled={busy} onClick={() => void save()} className={btnClass("primary", "sm")}>{busy ? "Guardando…" : "Guardar"}</button>
        </div>
      ) : null}
    </section>
  );
}
