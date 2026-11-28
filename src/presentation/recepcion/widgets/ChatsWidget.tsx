"use client";

import { useCallback, useEffect, useState } from "react";
import type { WidgetOptions } from "@/lib/reception/widgets";
import { SkeletonRows } from "@/presentation/ui/zs";
import { useClinicEvents } from "../useClinicEvents";
import { WidgetBody, WidgetEmpty } from "./shared";

type Conversation = { id: string; channel: string; unreadCount: number; lastMessageText: string | null; contact: { displayName: string } | null };

/** Chats recientes de pacientes (WhatsApp, Instagram, Messenger) con no leídos. Responder se hace en Mensajes. */
export default function ChatsWidget({ options }: { options: WidgetOptions["chats"] }) {
  const [items, setItems] = useState<Conversation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/chat-meta/conversations", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No pudimos cargar los mensajes.");
      setItems(json.items ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos cargar los mensajes.");
    }
  }, []);
  useEffect(() => void load(), [load]);
  useClinicEvents(["chats"], () => void load(), 45_000);

  if (error && !items) return <WidgetEmpty title="Mensajes no disponibles">{error} <button type="button" className="font-medium text-accent-deep underline" onClick={() => void load()}>Reintentar</button></WidgetEmpty>;
  if (!items) return <SkeletonRows rows={3} />;
  const list = items.filter((c) => !options.unreadOnly || c.unreadCount > 0).slice(0, 12);
  if (!list.length) return <WidgetEmpty title={options.unreadOnly ? "Sin mensajes por leer" : "Todavía no hay conversaciones"} />;
  return (
    <WidgetBody>
      <ul className="flex flex-col">
        {list.map((c) => (
          <li key={c.id}>
            <a href={`/crm/conversaciones?c=${encodeURIComponent(c.id)}`} className="flex items-center gap-3 border-b border-[rgba(13,27,42,.07)] py-2.5 hover:bg-white/60">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent-mist font-display text-[12px] font-bold text-accent-deep">{(c.contact?.displayName ?? "?").slice(0, 2).toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-semibold text-slate-900">{c.contact?.displayName ?? "Sin nombre"}</span>
                <span className="block truncate text-[12.5px] text-slate-500">{c.lastMessageText ?? ""}</span>
              </span>
              {c.unreadCount > 0 ? <span className="grid h-[22px] min-w-[22px] place-items-center rounded-full bg-[#e5484d] px-1.5 text-[11px] font-semibold text-white">{c.unreadCount}</span> : null}
            </a>
          </li>
        ))}
      </ul>
    </WidgetBody>
  );
}
