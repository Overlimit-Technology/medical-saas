/**
 * Canal de eventos en tiempo real por sede (sala de espera, agenda, caja, tareas, POS).
 *
 * publish() avisa por Postgres (NOTIFY), así llega a todos los procesos de la app; cada proceso
 * mantiene UNA conexión que escucha (LISTEN) y reparte a los navegadores conectados por SSE
 * (/api/eventos). Solo viaja el tipo de evento y un id: nunca datos de pacientes. El navegador,
 * al recibirlo, vuelve a pedir los datos con sus permisos de siempre.
 * Si la conexión de escucha falla, los navegadores siguen funcionando con su consulta periódica.
 */
import { Client } from "pg";
import { prisma } from "@/lib/prisma";

export type ClinicEventType = "appointments" | "waiting-room" | "tasks" | "cash" | "pos" | "chats";
export type ClinicEvent = { type: ClinicEventType; clinicId: string; id?: string; at: number };

const CHANNEL = "zensya_events";
type Listener = (event: ClinicEvent) => void;

type Bus = { listeners: Map<string, Set<Listener>>; client: Client | null; connecting: Promise<void> | null };
const g = globalThis as unknown as { zsBus?: Bus };
const bus: Bus = (g.zsBus ??= { listeners: new Map<string, Set<Listener>>(), client: null, connecting: null });

function deliver(event: ClinicEvent) {
  bus.listeners.get(event.clinicId)?.forEach((fn) => {
    try {
      fn(event);
    } catch {
      // Un navegador desconectado no debe botar a los demás.
    }
  });
}

async function ensureListening() {
  if (bus.client || bus.connecting) return bus.connecting ?? undefined;
  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!url) return;
  bus.connecting = (async () => {
    const client = new Client({ connectionString: url });
    try {
      await client.connect();
      client.on("notification", (msg) => {
        if (msg.channel !== CHANNEL || !msg.payload) return;
        try {
          deliver(JSON.parse(msg.payload) as ClinicEvent);
        } catch {
          // payload ajeno: se ignora
        }
      });
      const drop = () => {
        if (bus.client === client) bus.client = null;
      };
      client.on("error", drop);
      client.on("end", drop);
      await client.query(`LISTEN ${CHANNEL}`);
      bus.client = client;
    } catch (error) {
      console.error("[realtime] no se pudo escuchar eventos:", error instanceof Error ? error.message : error);
      await client.end().catch(() => undefined);
    } finally {
      bus.connecting = null;
    }
  })();
  return bus.connecting;
}

/** Suscribe un navegador a los eventos de su sede. Devuelve la función para desuscribir. */
export function subscribe(clinicId: string, listener: Listener) {
  void ensureListening();
  let set = bus.listeners.get(clinicId);
  if (!set) {
    set = new Set<Listener>();
    bus.listeners.set(clinicId, set);
  }
  const mine = set;
  mine.add(listener);
  return () => {
    mine.delete(listener);
    if (!mine.size) bus.listeners.delete(clinicId);
  };
}

/** Avisa a todos los conectados de la sede. Nunca lanza: el tiempo real es un extra, no un requisito. */
export async function publish(clinicId: string, type: ClinicEventType, id?: string) {
  const event: ClinicEvent = { type, clinicId, id, at: Date.now() };
  try {
    await prisma.$executeRawUnsafe("SELECT pg_notify($1, $2)", CHANNEL, JSON.stringify(event));
  } catch {
    deliver(event); // sin NOTIFY, al menos a los de este proceso
  }
}
