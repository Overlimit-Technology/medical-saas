"use client";

import { useEffect, useRef, useState } from "react";
import type { Lead } from "@/domain/leads/entities/Lead";
import { CHANNEL_LABELS } from "@/domain/leads/entities/Lead";

type Props = {
  lead: Lead;
  onSendMessage: (text: string, direction: "inbound" | "outbound") => void;
};

/**
 * Simulated chat UI per lead channel.
 *
 * INTEGRATION POINTS:
 * - Replace onSendMessage with real API calls per channel:
 *   - WhatsApp: Meta Business API → POST /messages
 *   - Instagram: Meta Graph API → POST /me/messages
 *   - Facebook: Meta Messenger API → POST /me/messages
 *   - Telegram: Telegram Bot API → POST /sendMessage
 *   - TikTok: TikTok Business API (when available)
 * - Incoming messages: connect via webhook endpoints
 * - See: src/server/leads/integrations/ for placeholder functions
 */
export default function LeadChat({ lead, onSendMessage }: Props) {
  const [text, setText] = useState("");
  const [sendAs, setSendAs] = useState<"outbound" | "inbound">("outbound");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lead.messages.length]);

  const handleSend = () => {
    if (!text.trim()) return;
    onSendMessage(text.trim(), sendAs);
    setText("");
  };

  return (
    <div className="flex h-full flex-col">
      {/* Channel indicator */}
      <div className="flex items-center gap-2 border-b border-line px-5 py-2">
        <span className="h-2 w-2 rounded-full bg-emerald-400" />
        <span className="text-[11px] font-medium text-ink-2">
          {CHANNEL_LABELS[lead.channel]}
        </span>
        <span className="text-[10px] italic text-ink-3">
          — Simulacion (preparado para API)
        </span>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-5 py-3">
        {lead.messages.length === 0 && (
          <div className="flex h-full items-center justify-center">
            <p className="text-xs text-ink-3">Sin mensajes. Inicia la conversacion.</p>
          </div>
        )}
        <div className="space-y-2">
          {lead.messages.map((msg) => {
            const isOutbound = msg.direction === "outbound";
            return (
              <div key={msg.id} className={`flex ${isOutbound ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[80%] rounded-2xl px-3.5 py-2 ${
                    isOutbound
                      ? "rounded-br-md bg-accent text-on-accent"
                      : "rounded-bl-md border border-line bg-surface-2 text-ink"
                  }`}
                >
                  <p className="text-[13px] leading-relaxed">{msg.text}</p>
                  <p
                    className={`mt-0.5 text-[9px] tabular-nums ${isOutbound ? "text-white/50" : "text-ink-3"}`}
                    style={{ fontFamily: "'IBM Plex Mono', var(--font-geist-mono), monospace" }}
                  >
                    {new Date(msg.createdAt).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Input area */}
      <div className="shrink-0 border-t border-line px-5 py-3">
        {/* Direction toggle (for simulation) */}
        <div className="mb-2 flex items-center gap-2">
          <span className="text-[10px] text-ink-3">Simular como:</span>
          <button
            type="button"
            onClick={() => setSendAs("outbound")}
            className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition ${sendAs === "outbound" ? "bg-accent text-on-accent" : "bg-surface-2 text-ink-2"}`}
          >
            Tu (saliente)
          </button>
          <button
            type="button"
            onClick={() => setSendAs("inbound")}
            className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition ${sendAs === "inbound" ? "bg-accent text-on-accent" : "bg-surface-2 text-ink-2"}`}
          >
            Lead (entrante)
          </button>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleSend(); }}
            placeholder={`Mensaje por ${CHANNEL_LABELS[lead.channel]}…`}
            className="flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-xs outline-none placeholder:text-ink-3 focus:border-ink-3"
          />
          <button
            type="button"
            onClick={handleSend}
            disabled={!text.trim()}
            className="rounded-xl bg-accent px-4 py-2 text-xs font-medium text-on-accent transition hover:bg-accent disabled:bg-line disabled:text-ink-3"
          >
            Enviar
          </button>
        </div>
      </div>
    </div>
  );
}
