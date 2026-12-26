"use client";

import { useState } from "react";
import { Send, Sparkles } from "lucide-react";
import { card, inputClass, messageOf, request, title, type Slot } from "./shared";

type ChatMessage = { role: "user" | "assistant"; text: string };

/** Escribir lo que se necesita con palabras propias. Solo aparece si la clínica tiene un asistente conectado. */
export default function AssistantChat({ api, onSlots }: { api: string; onSlots: (slots: Slot[] | null) => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [asking, setAsking] = useState(false);

  const ask = async () => {
    const text = input.trim();
    if (!text || asking) return;
    const next: ChatMessage[] = [...messages, { role: "user", text }];
    setMessages(next);
    setInput("");
    setAsking(true);
    onSlots(null);
    try {
      const json = await request<{ reply: string; slots: Slot[] }>(`${api}/assistant`, { messages: next }, "El asistente no pudo responder. Elige tu hora más abajo.");
      setMessages([...next, { role: "assistant", text: json.reply }]);
      onSlots(json.slots.length ? json.slots : null);
    } catch (error) {
      setMessages([...next, { role: "assistant", text: messageOf(error, "El asistente no pudo responder. Elige tu hora más abajo.") }]);
    } finally {
      setAsking(false);
    }
  };

  return (
    <section className={card}>
      <h2 className={`${title} flex items-center gap-2`}>
        <Sparkles className="h-4 w-4 text-accent-strong" /> Cuéntanos qué necesitas
      </h2>
      <p className="mt-1 text-[14px] text-ink-2">Por ejemplo: «una hora de kinesiología el jueves en la tarde». No escribas datos personales aquí.</p>
      {messages.length ? (
        <div className="mt-3 flex flex-col gap-2" aria-live="polite">
          {messages.map((m, i) => (
            <p key={i} className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-[14px] ${m.role === "user" ? "self-end bg-accent text-on-accent" : "self-start border border-line bg-surface-2 text-ink"}`}>
              {m.text}
            </p>
          ))}
        </div>
      ) : null}
      <div className="mt-3 flex gap-2">
        <input
          id="booking-chat"
          value={input}
          maxLength={300}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void ask();
          }}
          placeholder="Escribe aquí…"
          aria-label="Qué necesitas"
          className={inputClass}
        />
        <button type="button" onClick={() => void ask()} disabled={asking || !input.trim()} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-accent px-5 text-[14px] font-semibold text-on-accent transition hover:bg-accent-strong disabled:opacity-60">
          <Send className="h-4 w-4" />
          {asking ? "Buscando…" : "Buscar"}
        </button>
      </div>
    </section>
  );
}
