"use client";

import Link from "next/link";
import { useState } from "react";
import { Bot, CheckCircle2, CircleDashed, RotateCcw, Send } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { Button, Input, cn } from "@/presentation/ui";
import { SettingCard, SettingPage, SettingWait, ToggleCard, useSetting } from "../kit";

type Site = { websiteUrl: string | null; readAt: string | null; chars: number };
const linkCls = "inline-flex h-10 items-center rounded-full border border-slate-200 bg-white px-4 text-[14px] font-semibold text-ink transition hover:border-accent";

/** Mensajes y avisos › Asistente: qué sabe de la clínica, dónde contesta y una prueba. */
export default function AssistantSettings() {
  const toast = useToast();
  const know = useSetting("/api/ai/clinic-knowledge", (j) => ({ context: String(j.context ?? ""), site: j.website as Site, ready: j.ready !== false }));
  const chat = useSetting("/api/chat-meta/web-chat", (j) => { const s = j.settings as { enabled: boolean; aiAssistant: boolean }; return { enabled: s.enabled, aiAssistant: s.aiAssistant }; }, { method: "PUT", reply: true });
  const [busy, setBusy] = useState(false);
  const k = know.value;
  const w = chat.value;

  async function site(method: "POST" | "DELETE") {
    setBusy(true);
    const res = await fetch("/api/ai/clinic-knowledge", { method }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (!j?.ok) return toast({ message: j?.error ?? "No se pudo. Revisa tu conexión.", tone: "error" });
    toast({ message: method === "POST" ? "Listo: ya leyó tu página." : "Ya no usa tu página web.", tone: "success" });
    void know.load();
  }

  if (!k || !w) {
    return (
      <SettingPage id="assistant">
        <SettingWait error={know.error ?? chat.error} onRetry={() => { void know.load(); void chat.load(); }} />
      </SettingPage>
    );
  }
  const read = k.site.readAt ? new Date(k.site.readAt).toLocaleDateString("es-CL", { day: "numeric", month: "long", timeZone: "America/Santiago" }) : null;

  return (
    <SettingPage id="assistant" state={chat.state}>
      {k.ready ? null : (
        <SettingCard tone="warning" title="La IA todavía no está conectada">
          <p className="-mt-3 text-[14.5px] leading-relaxed text-ink-2">Puedes dejar todo listo, pero por ahora no sugiere respuestas ni contesta sola.</p>
        </SettingCard>
      )}

      <SettingCard icon={Bot} title="Lo que sabe de tu clínica" hint="Con esto sugiere qué responder. Nunca ve fichas ni datos de tus pacientes.">
        <ul className="-my-3 divide-y divide-slate-200/80">
          <Source ok title="Tratamientos y precios" text="Los que tienes en tu lista."><Link href="/configuracion/tratamientos" className={linkCls}>Ver</Link></Source>
          <Source ok title="Textos guardados" text="Los que usas para responder."><Link href="/configuracion/respuestas" className={linkCls}>Ver</Link></Source>
          <Source ok title="Días y horario" text="Cuándo atiendes y dónde estás."><Link href="/configuracion/horario" className={linkCls}>Ver</Link></Source>
          <Source ok={Boolean(k.site.chars)} title="Tu página web" text={!k.site.websiteUrl ? "Agrega la dirección de tu página y la lee completa." : k.site.chars ? `Leída el ${read}. Vuelve a leerla si la cambias.` : "Todavía no la lee."}>
            {!k.site.websiteUrl ? (
              <Link href="/configuracion/personalizacion" className={linkCls}>Agregar</Link>
            ) : (
              <>
                {k.site.chars ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => void site("DELETE")}>No usarla</Button> : null}
                <Button variant="secondary" size="sm" loading={busy} onClick={() => void site("POST")}>{k.site.chars ? "Leer de nuevo" : "Leer mi página"}</Button>
              </>
            )}
          </Source>
        </ul>
        <details className="text-[14.5px] text-ink-2">
          <summary className="cursor-pointer font-medium text-ink">Ver todo lo que sabe</summary>
          <pre className="zs-inset mt-3 max-h-[320px] overflow-auto whitespace-pre-wrap rounded-2xl p-4 font-sans text-[14px] leading-relaxed text-ink">{k.context}</pre>
        </details>
      </SettingCard>

      {w.enabled ? (
        <ToggleCard title="Que conteste solo en el chat de tu página" hint="Responde precios, horario y ubicación, y muestra horas libres. Se calla apenas alguien de tu equipo escribe." checked={w.aiAssistant} onChange={(aiAssistant) => void chat.save({ aiAssistant })} />
      ) : (
        <SettingCard title="Que conteste solo en el chat de tu página" hint="Primero enciende el chat de tu página web." action={<Link href="/configuracion/conexiones" className={linkCls}>Encender el chat</Link>} />
      )}

      {k.ready ? <Rehearsal /> : null}
    </SettingPage>
  );
}

function Source({ ok, title, text, children }: { ok: boolean; title: string; text: string; children: React.ReactNode }) {
  const Icon = ok ? CheckCircle2 : CircleDashed;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <Icon className={cn("h-5 w-5 shrink-0", ok ? "text-success" : "text-ink-3")} aria-hidden />
      <div className="min-w-[200px] flex-1">
        <p className="text-[15.5px] font-semibold text-ink">{title}</p>
        <p className="text-[14px] text-ink-2">{text}</p>
      </div>
      <div className="flex items-center gap-1.5">{children}</div>
    </li>
  );
}

type Turn = { role: "user" | "assistant"; text: string };
const TRY = ["¿Cuánto cuesta la primera consulta?", "¿Tienen hora el jueves en la tarde?", "¿Dónde están?"];

/** Conversación de prueba: no guarda nada ni le llega a nadie. */
function Rehearsal() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function ask(text: string) {
    if (!text.trim() || busy) return;
    const next = [...turns, { role: "user" as const, text: text.trim() }].slice(-12);
    setTurns(next);
    setDraft("");
    setBusy(true);
    const res = await fetch("/api/ai/assistant-lab", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string; text?: string; simulated?: boolean; bookingOnline?: boolean } | null;
    setBusy(false);
    if (!j?.ok || !j.text) return setNote(j?.error ?? "No pudo responder. Revisa tu conexión.");
    setTurns([...next, { role: "assistant", text: j.text }]);
    setNote(j.simulated ? "Es una respuesta de ejemplo: la IA todavía no está conectada." : j.bookingOnline ? null : "No ofrece horas porque la reserva por internet está apagada.");
  }

  return (
    <SettingCard title="Pruébalo" hint="Escribe como si fueras un paciente. No se guarda ni le llega a nadie." action={turns.length ? <Button variant="ghost" icon={RotateCcw} onClick={() => { setTurns([]); setNote(null); }}>Empezar de nuevo</Button> : null}>
      {turns.length ? (
        <ol className="zs-inset flex max-h-[360px] flex-col gap-2 overflow-auto rounded-2xl p-3.5" aria-live="polite">
          {turns.map((t, i) => (
            <li key={i} className={cn("max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed text-ink", t.role === "user" ? "self-end bg-white" : "self-start bg-accent-soft")}>{t.text}</li>
          ))}
          {busy ? <li className="text-[14px] text-ink-2">Escribiendo…</li> : null}
        </ol>
      ) : (
        <div className="flex flex-wrap gap-2">{TRY.map((t) => <button key={t} type="button" disabled={busy} onClick={() => void ask(t)} className={linkCls}>{t}</button>)}</div>
      )}
      {note ? <p role="status" className="-mt-2 text-[14px] text-amber-800">{note}</p> : null}
      <form className="flex gap-2.5" onSubmit={(e) => { e.preventDefault(); void ask(draft); }}>
        <Input aria-label="Mensaje de prueba" value={draft} maxLength={300} placeholder="Escribe una pregunta" onChange={(e) => setDraft(e.target.value)} />
        <Button type="submit" icon={Send} loading={busy} disabled={!draft.trim()}>Probar</Button>
      </form>
    </SettingCard>
  );
}
