"use client";

import { DateField } from "@/presentation/ui/DateField";
import { useEffect, useRef, useState } from "react";
import { ClockIcon } from "./icons";

type Scheduled = { id: string; sendAt: string; status: string };

const statusName: Record<string, string> = {
  PENDING: "Pendiente",
  SENDING: "En proceso",
  SENT: "Enviado",
  FAILED: "Falló",
  CANCELLED: "Cancelado",
  UNKNOWN: "Sin confirmación",
};

/** Programar un mensaje para esta conversación, con la lista de envíos ya programados. */
export default function ScheduledMessages({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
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

  const input = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => input.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    void load().catch(() => setNotice("No se pudieron cargar los mensajes programados."));
    // Se carga al abrir el panel; la ruta depende solo de la conversación.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  return (
    <form className="comp-panel zs-in" onSubmit={(event) => {
      event.preventDefault();
      void mutate("POST");
    }}>
      <span className="comp-panel-t"><ClockIcon size={13} /> Programar mensaje</span>
      <label className="sr" htmlFor="sched-text">Mensaje programado</label>
      <textarea id="sched-text" ref={input} maxLength={4096} required value={text} onChange={(event) => setText(event.target.value)}
        placeholder="Escribe el mensaje que se enviará más tarde" />
      <div className="row">
        <label className="sr" htmlFor="sched-time">Fecha y hora</label>
        <DateField id="sched-time" withTime value={time} onChange={setTime} allowClear={false} />
        <span style={{ flex: 1 }} />
        <button type="button" className="btn" onClick={onClose} disabled={busy}>Cerrar</button>
        <button className="btn btn-p" disabled={busy || !text.trim() || !time}>Programar</button>
      </div>
      {notice && <p role="status" className="hint">{notice}</p>}
      {items.length > 0 && (
        <ul className="sched-list">
          {items.map((item) => (
            <li key={item.id}>
              <time dateTime={item.sendAt}>{new Date(item.sendAt).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" })}</time>
              <span className="hint">{statusName[item.status]}</span>
              {item.status === "PENDING" && (
                <button type="button" className="lnk" disabled={busy} onClick={() => void mutate("DELETE", item.id)}>Cancelar</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
