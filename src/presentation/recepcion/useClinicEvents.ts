"use client";

import { useEffect, useRef } from "react";

type EventType = "appointments" | "waiting-room" | "tasks" | "cash" | "pos" | "chats";
type Handler = (event: { type: EventType; id: string | null }) => void;

const handlers = new Set<{ types: readonly EventType[]; fn: Handler }>();
let source: EventSource | null = null;

function connect() {
  if (source || typeof window === "undefined" || typeof EventSource === "undefined") return;
  source = new EventSource("/api/eventos");
  source.onmessage = (msg) => {
    try {
      const event = JSON.parse(msg.data) as { type: EventType; id: string | null };
      handlers.forEach((h) => h.types.includes(event.type) && h.fn(event));
    } catch {}
  };
  // EventSource reintenta solo; si el servidor no acepta SSE, queda la consulta periódica.
}

/**
 * Llama a `onEvent` cuando algo cambia en la sede (tiempo real por SSE, una sola conexión por
 * pestaña) y, como respaldo, cada `fallbackMs` y al volver a la pestaña.
 */
export function useClinicEvents(types: readonly EventType[], onEvent: () => void, fallbackMs = 30_000) {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  const key = types.join(",");
  useEffect(() => {
    const entry = { types: key.split(",") as EventType[], fn: () => cb.current() };
    handlers.add(entry);
    connect();
    const timer = window.setInterval(() => document.visibilityState === "visible" && cb.current(), fallbackMs);
    const onFocus = () => cb.current();
    window.addEventListener("focus", onFocus);
    return () => {
      handlers.delete(entry);
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      if (!handlers.size && source) {
        source.close();
        source = null;
      }
    };
  }, [key, fallbackMs]);
}
