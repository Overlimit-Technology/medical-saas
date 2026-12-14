"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Pause, Play, Plus, Send, Trash2, Webhook } from "lucide-react";
import { Badge, Button, Field, Input } from "@/presentation/ui";
import { Notice } from "@/presentation/ui/zs";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { WEBHOOK_EVENTS } from "@/lib/webhooks/events";

/**
 * F-062 · Webhooks de salida: a qué dirección avisar cuando se crean o cambian citas y pacientes. El secreto
 * para verificar la firma se muestra una sola vez. Los envíos se hacen cada 5 minutos con reintentos.
 */

type Endpoint = {
  id: string;
  url: string;
  events: string[];
  description: string | null;
  active: boolean;
  consecutiveFailures: number;
  lastDeliveryAt: string | null;
  lastStatus: number | null;
  disabledReason: string | null;
};
type Delivery = { id: string; endpointId: string; event: string; status: string; attempts: number; responseStatus: number | null; error: string | null; createdAt: string; nextAttemptAt: string };

const when = (iso: string) =>
  new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Santiago" }).format(new Date(iso));
const eventLabel = (k: string) => (k === "ping" ? "Prueba" : WEBHOOK_EVENTS.find((e) => e.key === k)?.label ?? k);
const host = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

export default function WebhooksPanel({ available }: { available: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [endpoints, setEndpoints] = useState<Endpoint[] | null>(null);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [events, setEvents] = useState<string[]>(["appointment.created", "appointment.updated", "appointment.cancelled"]);
  const [busy, setBusy] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/configuracion/webhooks", { cache: "no-store" }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res?.ok || !j?.ok) return;
    setEndpoints(j.endpoints);
    setDeliveries(j.deliveries);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const call = async (key: string, input: RequestInfo, init?: RequestInit) => {
    setBusy(key);
    const res = await fetch(input, init).catch(() => null);
    const j = await res?.json().catch(() => null);
    setBusy(null);
    if (!res?.ok || !j?.ok) {
      toast({ tone: "error", message: j?.error ?? "No se pudo completar." });
      return null;
    }
    return j;
  };

  const create = async () => {
    const j = await call("create", "/api/configuracion/webhooks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: url.trim(), events, description: description.trim() || null }),
    });
    if (!j) return;
    setSecret(j.secret);
    setUrl("");
    setDescription("");
    await load();
  };

  const test = async (e: Endpoint) => {
    const j = await call(`test:${e.id}`, `/api/configuracion/webhooks/${e.id}/probar`, { method: "POST" });
    if (!j) return;
    const r = j.result as { ok: boolean; status: number | null; error: string | null; ms: number };
    toast(r.ok ? { tone: "success", message: `Respondió ${r.status} en ${r.ms} ms.` } : { tone: "error", message: `Falló: ${r.error}` });
    await load();
  };

  const toggle = async (e: Endpoint) => {
    if (await call(`toggle:${e.id}`, `/api/configuracion/webhooks/${e.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: !e.active }) })) {
      toast({ tone: "success", message: e.active ? "Webhook pausado." : "Webhook reactivado. Avisará lo que cambie desde ahora." });
      await load();
    }
  };

  const remove = async (e: Endpoint) => {
    const yes = await confirm({ title: `¿Eliminar el webhook a ${host(e.url)}?`, message: "Se borra junto con su historial de envíos. No se puede deshacer.", confirmLabel: "Eliminar", tone: "danger" });
    if (!yes) return;
    if (await call(`del:${e.id}`, `/api/configuracion/webhooks/${e.id}`, { method: "DELETE" })) {
      toast({ tone: "success", message: "Webhook eliminado." });
      await load();
    }
  };

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text).catch(() => undefined);
    toast({ tone: "success", message: "Copiado." });
  };

  return (
    <section className="rounded-2xl border border-line bg-surface p-4">
      <h2 className="flex items-center gap-2 font-semibold text-ink">
        <Webhook className="h-4 w-4 text-ink-2" aria-hidden />
        Webhooks
      </h2>
      <p className="mt-1 text-sm text-ink-2">
        Zensya avisa a la dirección que indiques cuando se crea, cambia o anula una cita, o cuando hay pacientes nuevos o modificados. Se envían cada 5 minutos, firmados, y se reintentan hasta 12 horas si tu sistema no responde.
      </p>

      {secret ? (
        <div className="mt-3 rounded-xl border border-accent bg-accent/[0.06] p-3">
          <p className="text-sm font-medium text-ink">Copia el secreto ahora: es la única vez que se muestra.</p>
          <p className="mt-0.5 text-xs text-ink-2">Con él tu sistema verifica que el aviso viene de Zensya (cabecera Zensya-Signature).</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="break-all rounded-lg border border-line bg-white px-3 py-2 font-mono text-[13px] text-ink">{secret}</code>
            <Button size="sm" variant="secondary" icon={Copy} onClick={() => void copy(secret)}>
              Copiar
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSecret(null)}>
              Ya lo guardé
            </Button>
          </div>
        </div>
      ) : null}

      {endpoints?.length ? (
        <ul className="mt-3 divide-y divide-line">
          {endpoints.map((e) => (
            <li key={e.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                  <span className="break-all">{e.url}</span>
                  {e.active ? <Badge tone="success">Activo</Badge> : <Badge tone="warning">Pausado</Badge>}
                </p>
                <p className="text-xs text-ink-2">
                  {e.description ? `${e.description} · ` : ""}
                  {e.events.map(eventLabel).join(" · ")}
                </p>
                <p className="text-xs text-ink-2">
                  {e.lastDeliveryAt ? `Último envío ${when(e.lastDeliveryAt)} (${e.lastStatus ?? "sin respuesta"})` : "Sin envíos todavía"}
                  {e.consecutiveFailures ? ` · ${e.consecutiveFailures} fallo${e.consecutiveFailures === 1 ? "" : "s"} seguido${e.consecutiveFailures === 1 ? "" : "s"}` : ""}
                </p>
                {e.disabledReason && !e.active ? <p className="text-xs text-danger">{e.disabledReason}</p> : null}
              </div>
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="ghost" icon={Send} loading={busy === `test:${e.id}`} onClick={() => void test(e)}>
                  Probar
                </Button>
                <Button size="sm" variant="ghost" icon={e.active ? Pause : Play} loading={busy === `toggle:${e.id}`} onClick={() => void toggle(e)}>
                  {e.active ? "Pausar" : "Reactivar"}
                </Button>
                <Button size="sm" variant="ghost" icon={Trash2} loading={busy === `del:${e.id}`} onClick={() => void remove(e)}>
                  Eliminar
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : endpoints ? (
        <p className="mt-3 text-sm text-ink-2">Todavía no hay webhooks.</p>
      ) : null}

      {available ? (
        <div className="mt-4 grid gap-3 border-t border-line pt-4">
          <Field label="Dirección (https)" hint="La de tu sistema que recibirá los avisos. Debe ser pública.">
            <Input value={url} maxLength={500} placeholder="https://mi-sistema.cl/zensya/webhook" onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <Field label="Descripción (opcional)">
            <Input value={description} maxLength={80} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-sm font-medium text-ink">Qué avisar</legend>
            {WEBHOOK_EVENTS.map((ev) => (
              <label key={ev.key} className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={events.includes(ev.key)} onChange={(e) => setEvents((cur) => (e.target.checked ? [...cur, ev.key] : cur.filter((x) => x !== ev.key)))} />
                {ev.label} <code className="font-mono text-xs text-ink-2">{ev.key}</code>
              </label>
            ))}
          </fieldset>
          <div>
            <Button icon={Plus} loading={busy === "create"} disabled={!url.trim() || !events.length} onClick={() => void create()}>
              Agregar webhook
            </Button>
          </div>
        </div>
      ) : null}

      {deliveries.length ? (
        <div className="mt-4 border-t border-line pt-3">
          <h3 className="text-sm font-semibold text-ink">Últimos envíos</h3>
          <ul className="mt-1 divide-y divide-line text-xs">
            {deliveries.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="text-ink">
                  {when(d.createdAt)} · {eventLabel(d.event)} · {host(endpoints?.find((e) => e.id === d.endpointId)?.url ?? "")}
                </span>
                <span className="text-ink-2">
                  {d.status === "DELIVERED" ? <Badge tone="success">Entregado {d.responseStatus}</Badge> : d.status === "PENDING" ? <Badge tone="warning">Reintento {when(d.nextAttemptAt)}</Badge> : <Badge tone="danger">Falló</Badge>}
                  {d.status !== "DELIVERED" && d.error ? ` ${d.error}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Notice>
        Cada aviso es un POST JSON <code>{"{ id, type, createdAt, clinicId, data }"}</code> con las cabeceras <code>Zensya-Event</code>, <code>Zensya-Delivery</code> y{" "}
        <code>Zensya-Signature: t=…,v1=…</code>, donde v1 es el HMAC-SHA256 en hex de <code>{"`${t}.${cuerpo}`"}</code> con el secreto. Responde 2xx para darlo por recibido. Detalle en la documentación de la API.
      </Notice>
    </section>
  );
}
