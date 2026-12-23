"use client";

import { useState } from "react";
import { BarChart3, Copy } from "lucide-react";
import { Button, Select } from "@/presentation/ui";
import { Segmented } from "@/presentation/ui/zs";
import { useToast } from "@/presentation/common/dialogs";
import { REPORT_TABLES, powerQuery, sheetsScript, type ReportTable } from "@/lib/reportes/connect";

/** Rediseño fase 5 · «Conectar Power BI»: crea una llave que solo lee reportes y entrega el texto para pegar, con los pasos. */
export default function PowerBiPanel({ available, origin, onChanged }: { available: boolean; origin: string; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [app, setApp] = useState<"powerbi" | "excel" | "sheets">("powerbi");
  const [table, setTable] = useState<ReportTable>("citas");

  const connect = async () => {
    setBusy(true);
    const res = await fetch("/api/configuracion/api-keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Power BI y planillas", scopes: ["reports:read"] }) }).catch(() => null);
    const j = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok || !j?.ok) return toast({ tone: "error", message: j?.error ?? "No se pudo conectar." });
    setKey(j.key);
    await onChanged();
  };
  const text = key ? (app === "sheets" ? sheetsScript(origin, key) : powerQuery(origin, key, table)) : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ tone: "success", message: "Copiado. Ahora pégalo siguiendo los pasos." });
    } catch {
      toast({ tone: "error", message: "No se pudo copiar. Selecciona el texto y cópialo a mano." });
    }
  };
  const steps =
    app === "powerbi"
      ? ["En Power BI Desktop abre «Obtener datos» y elige «Consulta en blanco».", "Abre «Editor avanzado», borra lo que hay, pega el texto y aprieta «Listo».", "Si pregunta cómo conectarse, elige «Anónimo»: la llave ya va en el texto.", "Repite con cada tabla que quieras."]
      : app === "excel"
        ? ["En Excel abre Datos › Obtener datos › De otras fuentes › Consulta en blanco.", "Abre «Editor avanzado», borra lo que hay, pega el texto y aprieta «Listo».", "Si pregunta cómo conectarse, elige «Anónimo». Después aprieta «Cerrar y cargar».", "Para traer lo nuevo: Datos › Actualizar todo."]
        : ["En Google Sheets abre Extensiones › Apps Script.", "Borra lo que hay, pega el texto y aprieta «Ejecutar». Google te pedirá permiso.", "Cada tabla queda en su propia hoja.", "Para que se actualice solo, agrega un activador diario en el reloj de la izquierda."];

  return (
    <section id="power-bi" className="scroll-mt-6 rounded-2xl border border-line bg-surface p-4">
      <h2 className="flex items-center gap-2 font-semibold text-ink"><BarChart3 className="h-4 w-4" aria-hidden /> Power BI, Excel y Google Sheets</h2>
      <p className="mt-1 text-sm text-ink-2">Lleva citas, ingresos, tratamientos, insumos y sedes a tus propios gráficos. Solo lectura y sin nombres de pacientes, RUT ni datos clínicos.</p>
      {!key ? (
        <div className="mt-3"><Button loading={busy} disabled={!available} onClick={() => void connect()}>Conectar Power BI</Button></div>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          <Segmented label="Programa" value={app} onChange={setApp} items={[{ id: "powerbi", label: "Power BI" }, { id: "excel", label: "Excel" }, { id: "sheets", label: "Google Sheets" }]} />
          {app !== "sheets" ? <div className="max-w-xs"><Select value={table} onChange={(v) => setTable(v as ReportTable)} options={REPORT_TABLES.map((t) => ({ value: t.key, label: t.label }))} /></div> : null}
          <ol className="list-decimal space-y-1 pl-5 text-sm text-ink">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <pre className="max-h-56 overflow-auto rounded-lg bg-[#0d1b2a] p-3 font-mono text-[12px] leading-relaxed text-white">{text}</pre>
          <div className="flex flex-wrap items-center gap-3">
            <Button icon={Copy} onClick={() => void copy()}>Copiar texto</Button>
            <p className="text-sm text-ink-2">Contiene tu llave y no se vuelve a mostrar al salir. No la compartas. Para cortarla, revoca «Power BI y planillas» más abajo.</p>
          </div>
        </div>
      )}
    </section>
  );
}
