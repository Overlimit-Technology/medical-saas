"use client";

/** Formulario público de solicitudes de tareas (sin datos de salud). */
import { useState, type FormEvent } from "react";

export default function TaskRequestForm({ clave, clinicName }: { clave: string; clinicName: string | null }) {
  const [form, setForm] = useState({ title: "", details: "", requesterName: "", requesterContact: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (!clinicName) {
    return <main className="mx-auto max-w-md p-6 text-center text-slate-600">Este enlace no es válido.</main>;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/solicitud/${clave}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error || "No se pudo enviar.");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return <main className="mx-auto max-w-md p-6 text-center text-slate-700"><h1 className="text-xl font-semibold">Recibido</h1><p className="mt-2">{clinicName} revisará tu solicitud.</p></main>;
  }

  const input = "mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-[15px]";
  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="text-2xl font-semibold text-slate-900">Pedir una tarea</h1>
      <p className="mt-1 text-sm text-slate-600">Para {clinicName}. No escribas datos de salud aquí.</p>
      <form onSubmit={submit} className="mt-5 flex flex-col gap-4">
        <label className="text-sm font-medium text-slate-700">Qué necesitas<input className={input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required maxLength={160} /></label>
        <label className="text-sm font-medium text-slate-700">Detalles<textarea className={input} rows={3} value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} maxLength={1000} /></label>
        <label className="text-sm font-medium text-slate-700">Tu nombre<input className={input} value={form.requesterName} onChange={(e) => setForm({ ...form, requesterName: e.target.value })} required maxLength={120} /></label>
        <label className="text-sm font-medium text-slate-700">Cómo contactarte (opcional)<input className={input} value={form.requesterContact} onChange={(e) => setForm({ ...form, requesterContact: e.target.value })} maxLength={120} /></label>
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        <button type="submit" disabled={busy} className="rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Enviando…" : "Enviar solicitud"}</button>
      </form>
    </main>
  );
}
