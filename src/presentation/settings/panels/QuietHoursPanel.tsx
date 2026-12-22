"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/presentation/common/dialogs";
import { crmInput, Field, Switch } from "@/presentation/crm/ui";
import { zs } from "@/presentation/ui/zs";

type Quiet = { quietStart: string | null; quietEnd: string | null };

export default function QuietHoursPanel() {
  const toast = useToast();
  const [s, setS] = useState<Quiet | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/crm/settings", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; item?: Quiet }) => (j.ok && j.item ? setS({ quietStart: j.item.quietStart, quietEnd: j.item.quietEnd }) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);

  async function save(patch: Partial<Quiet>, message: string) {
    if (!s) return;
    const before = s;
    setS({ ...s, ...patch });
    setBusy(true);
    try {
      const res = await fetch("/api/crm/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudo guardar.");
      toast({ tone: "success", message });
    } catch (err) {
      setS(before);
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setBusy(false);
    }
  }

  if (failed) return <p role="alert" className="text-[14px] text-danger">No pudimos cargar este ajuste. Recarga la página.</p>;
  if (!s) return <p className="text-[13px] text-slate-500">Cargando…</p>;
  const on = Boolean(s.quietStart && s.quietEnd);
  return (
    <section className={`${zs.card} max-w-2xl`}>
      <label className="flex items-center gap-3 text-[15px] font-semibold text-slate-900">
        <Switch checked={on} disabled={busy} label="Horario sin mensajes" onChange={(v) => void save(v ? { quietStart: "21:00", quietEnd: "08:00" } : { quietStart: null, quietEnd: null }, v ? "Listo: de noche no saldrán correos." : "Horario sin mensajes apagado.")} />
        No enviar correos de noche
      </label>
      <p className="mt-2 text-[13px] text-slate-500">{on ? `Entre las ${s.quietStart} y las ${s.quietEnd} los correos de tus automatizaciones esperan, y salen cuando termina.` : "Hoy pueden salir a cualquier hora. Recomendado: de 21:00 a 08:00."}</p>
      {on ? (
        <div className="mt-4 grid max-w-sm grid-cols-2 gap-3">
          <Field label="Desde"><input className={crmInput} type="time" value={s.quietStart ?? ""} onChange={(e) => e.target.value && void save({ quietStart: e.target.value }, "Horario guardado.")} /></Field>
          <Field label="Hasta"><input className={crmInput} type="time" value={s.quietEnd ?? ""} onChange={(e) => e.target.value && void save({ quietEnd: e.target.value }, "Horario guardado.")} /></Field>
        </div>
      ) : null}
    </section>
  );
}
