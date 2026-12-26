"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Ventana del chat del sitio de la clínica (se abre dentro del botón del sitio). Primero pide nombre, una
// forma de contacto y el consentimiento; después muestra la conversación y consulta las respuestas cada
// pocos segundos mientras la ventana está visible.

type Message = { id: string; from: "visitor" | "clinic"; author: string | null; text: string; at: string };

type Props = { chatKey: string; clinicName: string; title: string; greeting: string; color: string };

const POLL_MS = 4000;

function storageKey(chatKey: string) {
  return `zensya-webchat:${chatKey}`;
}

function readToken(chatKey: string) {
  try {
    return window.localStorage.getItem(storageKey(chatKey));
  } catch {
    return null;
  }
}

function writeToken(chatKey: string, token: string | null) {
  try {
    if (token) window.localStorage.setItem(storageKey(chatKey), token);
    else window.localStorage.removeItem(storageKey(chatKey));
  } catch {
    // Sin almacenamiento (modo privado): el chat funciona igual mientras la ventana siga abierta.
  }
}

function timeLabel(iso: string) {
  return new Date(iso).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export default function WebChatWindow({ chatKey, clinicName, title, greeting, color }: Props) {
  const base = `/api/public/webchat/${encodeURIComponent(chatKey)}`;
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [form, setForm] = useState({ name: "", contact: "", consent: false });
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setToken(readToken(chatKey));
    setReady(true);
  }, [chatKey]);

  const forget = useCallback(
    (message: string) => {
      writeToken(chatKey, null);
      setToken(null);
      setMessages([]);
      setError(message);
    },
    [chatKey]
  );

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${base}/messages`, { headers: { "x-webchat-token": token }, cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string; error?: string; messages?: Message[] };
      if (res.status === 401) return forget(data.error ?? "Escríbenos de nuevo.");
      if (data.ok && data.messages) setMessages(data.messages);
    } catch {
      // Sin conexión: se reintenta en la próxima vuelta.
    }
  }, [base, token, forget]);

  useEffect(() => {
    if (!token) return;
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [token, load]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length]);

  const start = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const contact = form.contact.trim();
    const isMail = contact.includes("@");
    setBusy(true);
    try {
      const res = await fetch(`${base}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.name, email: isMail ? contact : null, phone: isMail ? null : contact, consent: form.consent }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; token?: string };
      if (!data.ok || !data.token) return setError(data.error ?? "No pudimos abrir el chat. Intenta de nuevo.");
      writeToken(chatKey, data.token);
      setToken(data.token);
    } catch {
      setError("Sin conexión. Revisa tu internet e intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || !token || busy) return;
    setBusy(true);
    setError(null);
    const optimistic: Message = { id: `tmp-${Date.now()}`, from: "visitor", author: null, text, at: new Date().toISOString() };
    setMessages((prev) => [...prev, optimistic]);
    setDraft("");
    try {
      const res = await fetch(`${base}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-webchat-token": token },
        body: JSON.stringify({ text }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; messages?: Message[] };
      if (res.status === 401) return forget(data.error ?? "Escríbenos de nuevo.");
      if (!data.ok || !data.messages) {
        setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
        setDraft(text);
        return setError(data.error ?? "No se pudo enviar. Intenta de nuevo.");
      }
      setMessages(data.messages);
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      setDraft(text);
      setError("Sin conexión. Tu mensaje no se envió.");
    } finally {
      setBusy(false);
    }
  };

  const canStart = form.name.trim().length >= 2 && form.contact.trim().length >= 6 && form.consent && !busy;

  return (
    <div className="flex h-screen flex-col bg-white font-sans text-slate-800" style={{ colorScheme: "light" }}>
      <header className="shrink-0 px-5 pb-4 pt-5 pr-14 text-white" style={{ background: color }}>
        <p className="text-[13px] font-medium opacity-90">{clinicName}</p>
        <h1 className="text-[19px] font-bold leading-tight">{title}</h1>
      </header>

      {!ready ? null : !token ? (
        <form onSubmit={start} className="flex flex-1 flex-col gap-3 overflow-y-auto p-5">
          <p className="rounded-2xl rounded-tl-sm bg-slate-100 px-4 py-3 text-[15px]">{greeting}</p>
          <p className="text-[13px] text-slate-500">Cuéntanos quién eres para poder responderte, aunque cierres esta ventana.</p>
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            Tu nombre
            <input
              className="h-11 rounded-xl border border-slate-300 px-3 text-[15px] font-normal outline-none focus:border-slate-500"
              value={form.name}
              maxLength={60}
              autoComplete="name"
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1 text-[13px] font-semibold">
            Correo o teléfono
            <input
              className="h-11 rounded-xl border border-slate-300 px-3 text-[15px] font-normal outline-none focus:border-slate-500"
              value={form.contact}
              maxLength={120}
              autoComplete="email"
              placeholder="nombre@correo.cl o +56 9 1234 5678"
              onChange={(e) => setForm({ ...form, contact: e.target.value })}
            />
          </label>
          <label className="flex items-start gap-2 text-[13px] text-slate-600">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} />
            <span>
              Acepto que {clinicName} use mis datos solo para responder esta consulta (Ley 19.628). No compartas aquí información de salud: para eso agenda una hora.
            </span>
          </label>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
          <button type="submit" disabled={!canStart} className="mt-auto h-11 rounded-full text-[15px] font-bold text-white transition disabled:opacity-40" style={{ background: color }}>
            {busy ? "Abriendo…" : "Empezar a chatear"}
          </button>
        </form>
      ) : (
        <>
          <div ref={listRef} className="flex flex-1 flex-col gap-2 overflow-y-auto px-4 py-4" aria-live="polite">
            <p className="max-w-[85%] self-start rounded-2xl rounded-tl-sm bg-slate-100 px-4 py-2.5 text-[15px]">{greeting}</p>
            {messages.map((m) =>
              m.from === "visitor" ? (
                <div key={m.id} className="max-w-[85%] self-end">
                  <p className="whitespace-pre-wrap rounded-2xl rounded-tr-sm px-4 py-2.5 text-[15px] text-white" style={{ background: color }}>{m.text}</p>
                  <p className="mt-0.5 text-right text-[11px] text-slate-400">{timeLabel(m.at)}</p>
                </div>
              ) : (
                <div key={m.id} className="max-w-[85%] self-start">
                  <p className="whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-slate-100 px-4 py-2.5 text-[15px]">{m.text}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{m.author ?? "Equipo"} · {timeLabel(m.at)}</p>
                </div>
              )
            )}
            {messages.length > 0 && messages[messages.length - 1].from === "visitor" && (
              <p className="self-center pt-1 text-[12px] text-slate-400">Te responderemos aquí. Si cierras la ventana, vuelve a abrir el chat para ver la respuesta.</p>
            )}
          </div>
          {error && <p role="alert" className="mx-4 mb-2 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
          <form
            className="flex shrink-0 items-end gap-2 border-t border-slate-200 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <label className="sr-only" htmlFor="webchat-draft">Escribe tu mensaje</label>
            <textarea
              id="webchat-draft"
              rows={1}
              maxLength={1000}
              value={draft}
              placeholder="Escribe tu mensaje"
              className="max-h-32 min-h-[44px] flex-1 resize-none rounded-2xl border border-slate-300 px-3 py-2.5 text-[15px] outline-none focus:border-slate-500"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button type="submit" disabled={!draft.trim() || busy} className="h-11 shrink-0 rounded-full px-4 text-[14px] font-bold text-white transition disabled:opacity-40" style={{ background: color }}>
              Enviar
            </button>
          </form>
        </>
      )}
    </div>
  );
}
