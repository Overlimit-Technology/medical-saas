"use client";

import { useState } from "react";

type Scheduled = { id: string; sendAt: string; status: string };

const statusName: Record<string, string> = {
  PENDING: "Pendiente",
  SENDING: "En proceso",
  SENT: "Enviado",
  FAILED: "Falló",
  CANCELLED: "Cancelado",
  UNKNOWN: "Sin confirmación",
};

export default function ScheduledMessages({ conversationId }: { conversationId: string }) {
  const [items, setItems] = useState<Scheduled[]>([]);
  const [text, setText] = useState("");
  const [time, setTime] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const route = `/api/chat-meta/conversations/${encodeURIComponent(conversationId)}/scheduled`;

  async function load() {
    const response = await fetch(route, { cache: "no-store" });
    if (!response.ok) throw new Error("No se pudieron cargar los mensajes programados.");
    const data = await response.json() as { items: Scheduled[] };
    setItems(data.items);
  }

  async function mutate(method: "POST" | "DELETE", id?: string) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      const response = method === "POST"
        ? await fetch(route, {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, sendAt: new Date(time).toISOString() }),
          })
        : await fetch(`${route}?id=${encodeURIComponent(id ?? "")}`, { method });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setNotice(data?.error ?? "No se pudo cambiar el envío.");
        return;
      }
      if (method === "POST") {
        setText("");
        setTime("");
      }
      await load();
      setNotice(method === "POST" ? "Mensaje programado." : "Envío cancelado.");
    } catch {
      setNotice("No pudimos confirmar el estado. Abre de nuevo la lista de envíos.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mb-2" onToggle={(event) => {
      if (event.currentTarget.open) void load().catch(() => setNotice("No se pudieron cargar los mensajes programados."));
    }}>
      <summary className="cursor-pointer text-sm">Programar mensaje</summary>
      <form className="mt-2 flex flex-wrap gap-2" onSubmit={(event) => {
        event.preventDefault();
        void mutate("POST");
      }}>
        <textarea aria-label="Mensaje programado" className="min-w-48 flex-1 rounded-lg border bg-transparent p-2"
          maxLength={4096} required value={text} onChange={(event) => setText(event.target.value)} />
        <label className="text-sm">Fecha y hora local
          <input type="datetime-local" className="block rounded-lg border bg-transparent p-2" required
            value={time} onChange={(event) => setTime(event.target.value)} />
        </label>
        <button className="rounded-full border px-3 text-sm" disabled={busy || !text.trim()}>Programar</button>
      </form>
      <p role="status" className="text-sm">{notice}</p>
      {items.length > 0 && (
        <ul className="mt-2 max-h-32 space-y-1 overflow-auto text-sm">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2">
              <time dateTime={item.sendAt}>{new Date(item.sendAt).toLocaleString("es-CL")}</time>
              <span>{statusName[item.status]}</span>
              {item.status === "PENDING" && (
                <button type="button" className="underline" disabled={busy}
                  onClick={() => void mutate("DELETE", item.id)}>Cancelar</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
