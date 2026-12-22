"use client";

/** Lo que la IA sabe de la sede para sugerir respuestas, y una prueba como si fueras un paciente. */
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { FlaskConical, Globe, RotateCcw, Send } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { crmInput } from "@/presentation/crm/ui";

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[18px] border border-slate-200/70 bg-white p-5 ${className}`}>{children}</div>;
}

type WebsiteStatus = { websiteUrl: string | null; readUrl: string | null; readAt: string | null; chars: number; preview: string };

/** IA08 e IA12 (F-070, F-074): lo que la IA usa para sugerir respuestas y en el asistente de reserva. */
export default function AssistantPanel() {
  const toast = useToast();
  const [data, setData] = useState<{ context: string; website: WebsiteStatus } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const res = await fetch("/api/ai/clinic-knowledge", { cache: "no-store" });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; context?: string; website?: WebsiteStatus } | null;
      if (!res.ok || !j?.ok || !j.website) throw new Error(j?.error || "No se pudo cargar.");
      setData({ context: j.context ?? "", website: j.website });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar.");
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function run(method: "POST" | "DELETE") {
    setBusy(true);
    try {
      const res = await fetch("/api/ai/clinic-knowledge", { method });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; pages?: number } | null;
      if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudo completar.");
      toast({ tone: "success", message: method === "POST" ? `Sitio leído: ${j.pages ?? 1} ${j.pages === 1 ? "página" : "páginas"}.` : "La IA ya no usa el texto del sitio." });
      await load();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo completar." });
    } finally {
      setBusy(false);
    }
  }

  const w = data?.website;
  const readAt = w?.readAt ? new Date(w.readAt).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago" }) : null;
  return (
    <div className="flex flex-col gap-5">
      <p className="max-w-3xl text-[14px] leading-relaxed text-slate-600">
        La IA usa datos públicos de tu clínica: nunca recibe la ficha ni los datos de pacientes. En Conversaciones, una persona revisa cada sugerencia antes de enviarla.
      </p>
      {error ? <Panel><p className="text-[13px] text-rose-600">{error}</p></Panel> : null}
      <Panel className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-accent-mist text-accent-strong"><Globe className="h-5 w-5" strokeWidth={1.9} /></span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-[15px] font-bold text-slate-900">Tu sitio web</p>
            <p className="text-[13px] leading-relaxed text-slate-500">
              {!w ? "Cargando…" : !w.websiteUrl ? "Todavía no hay un sitio web en los datos de la sede." : readAt ? `Leído el ${readAt} (${w.chars.toLocaleString("es-CL")} caracteres de ${w.readUrl?.replace(/^https?:\/\//, "")}).` : `${w.websiteUrl.replace(/^https?:\/\//, "")} todavía no se ha leído.`}
            </p>
            <p className="mt-1 text-[12px] text-slate-400">Se lee la portada y hasta 4 páginas del mismo sitio (servicios, precios, contacto…). Vuelve a leerlo cuando cambies tu web.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {w?.websiteUrl ? (
            <button type="button" disabled={busy} onClick={() => void run("POST")} className="inline-flex h-9 items-center rounded-full bg-accent px-4 text-[13px] font-bold text-ink transition hover:brightness-95 disabled:opacity-60">
              {busy ? "Leyendo…" : readAt ? "Volver a leer" : "Leer mi sitio web"}
            </button>
          ) : null}
          {w?.chars ? (
            <button type="button" disabled={busy} onClick={() => void run("DELETE")} className="inline-flex h-9 items-center rounded-full border border-slate-200 px-4 text-[13px] font-semibold text-slate-600 transition hover:border-slate-300 disabled:opacity-60">
              Dejar de usarlo
            </button>
          ) : null}
          <Link href="/configuracion/personalizacion" className="inline-flex h-9 items-center rounded-full px-3 text-[13px] font-semibold text-slate-500 hover:text-slate-900">
            {w?.websiteUrl ? "Cambiar la dirección →" : "Agregar el sitio web →"}
          </Link>
        </div>
      </Panel>
      <p className="text-[13px] text-slate-500">
        También usa tus <Link href="/configuracion/respuestas" className="font-semibold text-accent-strong hover:underline">respuestas guardadas</Link> y tus <Link href="/configuracion/tratamientos" className="font-semibold text-accent-strong hover:underline">tratamientos y precios</Link>.
      </p>
      <AssistantLab />
      {data ? (
        <details className="rounded-[18px] border border-slate-200/70 bg-white p-5">
          <summary className="cursor-pointer text-[13.5px] font-semibold text-slate-900">Ver exactamente lo que recibe la IA</summary>
          <pre className="mt-3 max-h-[420px] overflow-auto whitespace-pre-wrap rounded-[12px] bg-slate-50 p-4 font-mono text-[12px] leading-relaxed text-slate-700">{data.context}</pre>
        </details>
      ) : null}
    </div>
  );
}

type LabTurn = { role: "user" | "assistant"; text: string };

/** F-073 · Probar el asistente como si fueras un paciente: no guarda mensajes ni escribe a nadie. */
function AssistantLab() {
  const [turns, setTurns] = useState<LabTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;
    const next = [...turns, { role: "user" as const, text }].slice(-12);
    setTurns(next);
    setDraft("");
    setBusy(true);
    try {
      const res = await fetch("/api/ai/assistant-lab", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; text?: string; simulated?: boolean; bookingOnline?: boolean } | null;
      if (!res.ok || !j?.ok || !j.text) throw new Error(j?.error || "El asistente no pudo responder.");
      setTurns([...next, { role: "assistant", text: j.text }]);
      setNote(
        j.simulated
          ? "Respuesta simulada: falta la clave de IA en el servidor, así que el asistente no lee lo que escribes."
          : j.bookingOnline
            ? null
            : "La reserva en línea no está activa: el asistente responde, pero no ofrece horas ni enlace."
      );
    } catch (err) {
      setTurns(next);
      setNote(err instanceof Error ? err.message : "El asistente no pudo responder.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-accent-mist text-accent-strong"><FlaskConical className="h-5 w-5" strokeWidth={1.9} /></span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-[15px] font-bold text-slate-900">Probar el asistente</p>
          <p className="text-[13px] leading-relaxed text-slate-500">
            Escribe como lo haría un paciente («¿cuánto cuesta una limpieza?», «¿tienen hora el jueves en la tarde?») y mira qué respondería en el chat del sitio. Es una prueba: no se guarda ni le llega a nadie.
          </p>
        </div>
        {turns.length ? (
          <button type="button" onClick={() => { setTurns([]); setNote(null); }} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-slate-500 hover:text-slate-900">
            <RotateCcw className="h-4 w-4" aria-hidden /> Empezar de nuevo
          </button>
        ) : null}
      </div>
      {turns.length ? (
        <ol className="flex max-h-[360px] flex-col gap-2 overflow-auto rounded-[14px] bg-slate-50 p-3" aria-live="polite">
          {turns.map((t, i) => (
            <li key={i} className={t.role === "user" ? "self-end max-w-[85%] rounded-[14px] bg-white px-3 py-2 text-[13px] text-slate-800 shadow-sm" : "self-start max-w-[85%] whitespace-pre-wrap rounded-[14px] bg-accent-mist px-3 py-2 text-[13px] text-slate-800"}>
              {t.role === "assistant" ? <span className="mb-0.5 block text-[11px] font-semibold text-accent-strong">Asistente virtual</span> : null}
              {t.text}
            </li>
          ))}
          {busy ? <li className="self-start text-[12px] text-slate-400">El asistente está escribiendo…</li> : null}
        </ol>
      ) : null}
      {note ? <p className="text-[12.5px] text-amber-700">{note}</p> : null}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="sr-only" htmlFor="assistant-lab-input">Mensaje de prueba</label>
        <input id="assistant-lab-input" value={draft} maxLength={300} onChange={(e) => setDraft(e.target.value)} placeholder="Escribe como si fueras un paciente" className={crmInput} />
        <button type="submit" disabled={busy || !draft.trim()} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-bold text-ink transition hover:brightness-95 disabled:opacity-60">
          <Send className="h-4 w-4" aria-hidden /> Probar
        </button>
      </form>
    </Panel>
  );
}
