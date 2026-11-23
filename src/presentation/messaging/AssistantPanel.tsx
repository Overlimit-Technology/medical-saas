"use client";

import { useEffect, useRef, useState } from "react";
import { CHANNEL_META, type AssistantAnswer } from "@/domain/messaging/entities";
import { CloseIcon, SendIcon, SparkIcon } from "./icons";

type Turn = { id: number; question: string; answer: AssistantAnswer | null; error: string | null };

const SUGGESTIONS = [
  "¿Quién preguntó por precios esta semana?",
  "¿Qué pacientes están esperando respuesta?",
  "¿Qué reclamos hay abiertos?",
  "Resume la conversación con Martín",
];

type Props = {
  demo: boolean;
  onAsk: (question: string) => Promise<AssistantAnswer>;
  onOpenConversation: (id: string) => void;
  onClose: () => void;
};

export default function AssistantPanel({ demo, onAsk, onOpenConversation, onClose }: Props) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    input.current?.focus();
    const esc = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [turns]);

  const ask = async (text: string) => {
    const clean = text.trim();
    if (clean.length < 3 || busy) return;
    const id = Date.now();
    setTurns((current) => [...current, { id, question: clean, answer: null, error: null }]);
    setQuestion("");
    setBusy(true);
    try {
      const answer = await onAsk(clean);
      setTurns((current) => current.map((turn) => (turn.id === id ? { ...turn, answer } : turn)));
    } catch (error) {
      setTurns((current) => current.map((turn) => (turn.id === id ? { ...turn, error: error instanceof Error ? error.message : "La IA no pudo responder." } : turn)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ai" role="dialog" aria-label="Preguntar a la IA" aria-modal="false">
      <div className="ai-h">
        <h2>
          <SparkIcon size={18} />
          Preguntar a la IA
        </h2>
        <button type="button" className="btn icon-b" aria-label="Cerrar" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <div className="ai-b" aria-live="polite">
        <p className="hint" style={{ margin: 0 }}>
          Pregunta sobre los chats de esta sede. La IA solo lee las conversaciones de la bandeja y cita de dónde sacó cada dato.
          {demo ? " En el modo prototipo responde un asistente simulado con los datos de ejemplo." : " Revisa siempre la respuesta antes de actuar."}
        </p>
        {turns.length === 0 && (
          <div className="chips" role="group" aria-label="Preguntas de ejemplo">
            {SUGGESTIONS.map((item) => (
              <button key={item} type="button" className="chip" onClick={() => void ask(item)}>
                {item}
              </button>
            ))}
          </div>
        )}
        {turns.map((turn) => (
          <div key={turn.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div className="ai-q">{turn.question}</div>
            {!turn.answer && !turn.error && (
              <div className="ai-a" role="status">
                <span className="hint" style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span className="spin" aria-hidden="true" /> Revisando los chats…
                </span>
              </div>
            )}
            {turn.error && <div className="alert err" role="alert">{turn.error}</div>}
            {turn.answer && (
              <div className="ai-a">
                <p>{turn.answer.answer}</p>
                {turn.answer.citations.length > 0 && (
                  <div className="ai-src" aria-label="Conversaciones citadas">
                    {turn.answer.citations.map((citation) => (
                      <button
                        key={`${turn.id}-${citation.conversationId}`}
                        type="button"
                        className="chip"
                        title={citation.excerpt || undefined}
                        onClick={() => onOpenConversation(citation.conversationId)}
                      >
                        <span className="dot" style={{ background: CHANNEL_META[citation.channel].color }} aria-hidden="true" />
                        {citation.contactName}
                      </button>
                    ))}
                  </div>
                )}
                <span className="ai-meta">
                  {turn.answer.simulated ? "IA simulada (prototipo) · respuesta calculada con los datos de la bandeja" : `Gemini · ${turn.answer.model} · revisa antes de actuar`}
                </span>
              </div>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="ai-f">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void ask(question);
          }}
        >
          <label className="sr" htmlFor="ai-question">Pregunta para la IA</label>
          <input id="ai-question" ref={input} value={question} maxLength={500} onChange={(event) => setQuestion(event.target.value)} placeholder="Ej.: ¿quién pidió hora para el lunes?" />
          <button type="submit" className="btn btn-p btn-l" disabled={busy || question.trim().length < 3} aria-label="Preguntar">
            <SendIcon />
          </button>
        </form>
        <span className="hint">No escribas datos sensibles en la pregunta. Las preguntas no se guardan.</span>
      </div>
    </div>
  );
}
