import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/lib/secretBox";
import { AuditService } from "@/server/audit/AuditService";
import { getEntitlements } from "@/server/plans/EntitlementsService";
import { hasFeature } from "@/lib/plans/entitlements";
import { InternalAlertsService } from "@/server/internal-alerts/InternalAlertsService";
import { APPOINTMENT_SELECT, PATIENT_SELECT, toApiAppointment, toApiPatient } from "@/server/api/serializers";
import { allowPrivateWebhooks, safePost } from "@/server/webhooks/safePost";
import {
  DISABLE_AFTER_FAILURES,
  checkWebhookUrl,
  isWebhookEvent,
  nextRetryAt,
  signPayload,
  type WebhookEvent,
} from "@/lib/webhooks/webhooks";

/**
 * F-062 · Webhooks de salida. Cada ciclo (cron cada 5 min): 1) escanea citas y pacientes cambiados desde el
 * último corte de cada destino y crea envíos; 2) envía los pendientes con firma HMAC y reintentos;
 * 3) borra el historial de más de 30 días. Escanear en vez de engancharse a cada escritura cubre todos los
 * caminos (agenda, reserva online, portal, importaciones) sin tocarlos.
 */

export class WebhookError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const MAX_ENDPOINTS = 5;
const SCAN_BATCH = 200;
/** Margen para no leer filas de transacciones que aún no terminan. */
const SCAN_LAG_MS = 5_000;
const KEEP_DAYS = 30;

type EndpointRow = { id: string; clinicId: string; url: string; events: string[]; secretEnc: string; cursorAppointments: Date; cursorPatients: Date };

/** Avanza el corte sin saltarse filas con el mismo updatedAt que quedaron fuera del lote. */
export function advanceCursor<T extends { updatedAt: Date }>(rows: T[], batch: number, until: Date): { take: T[]; cursor: Date } {
  if (rows.length < batch) return { take: rows, cursor: until };
  const last = rows[rows.length - 1].updatedAt.getTime();
  const take = rows.filter((r) => r.updatedAt.getTime() < last);
  // Si todo el lote comparte el mismo instante, se acepta (caso extremo de importación masiva).
  return take.length ? { take, cursor: new Date(last - 1) } : { take: rows, cursor: new Date(last) };
}

export function appointmentEvent(a: { createdAt: Date; status: string; cancelledAt: Date | null }, cursor: Date): WebhookEvent {
  if (a.createdAt > cursor) return "appointment.created";
  if (a.status === "CANCELLED" && a.cancelledAt && a.cancelledAt > cursor) return "appointment.cancelled";
  return "appointment.updated";
}

export const WebhookService = {
  async list(clinicId: string) {
    const [endpoints, deliveries] = await Promise.all([
      prisma.webhookEndpoint.findMany({
        where: { clinicId },
        orderBy: { createdAt: "asc" },
        select: { id: true, url: true, events: true, description: true, active: true, consecutiveFailures: true, lastDeliveryAt: true, lastStatus: true, disabledReason: true, createdAt: true },
      }),
      prisma.webhookDelivery.findMany({
        where: { clinicId },
        orderBy: { createdAt: "desc" },
        take: 25,
        select: { id: true, endpointId: true, event: true, status: true, attempts: true, responseStatus: true, error: true, createdAt: true, deliveredAt: true, nextAttemptAt: true },
      }),
    ]);
    const iso = (d: Date | null) => d?.toISOString() ?? null;
    return {
      endpoints: endpoints.map((e) => ({ ...e, lastDeliveryAt: iso(e.lastDeliveryAt), createdAt: e.createdAt.toISOString() })),
      deliveries: deliveries.map((d) => ({ ...d, createdAt: d.createdAt.toISOString(), deliveredAt: iso(d.deliveredAt), nextAttemptAt: d.nextAttemptAt.toISOString() })),
    };
  },

  async create(clinicId: string, input: { url: string; events: string[]; description?: string | null }, actorId: string, req?: Request) {
    const checked = checkWebhookUrl(input.url, allowPrivateWebhooks());
    if (!checked.ok) throw new WebhookError(400, checked.error);
    const events = Array.from(new Set(input.events)).filter(isWebhookEvent);
    if (!events.length) throw new WebhookError(400, "Elige al menos un evento.");
    if ((await prisma.webhookEndpoint.count({ where: { clinicId } })) >= MAX_ENDPOINTS) throw new WebhookError(409, `Máximo ${MAX_ENDPOINTS} destinos por sede.`);
    const secret = `whsec_${randomBytes(24).toString("base64url")}`;
    const now = new Date();
    const row = await prisma.webhookEndpoint.create({
      data: { clinicId, url: checked.url.toString(), events, description: input.description?.trim() || null, secretEnc: encryptSecret(secret), createdById: actorId, cursorAppointments: now, cursorPatients: now },
      select: { id: true },
    });
    await AuditService.record(
      { clinicId, actorId, module: "configuracion", action: "webhook_created", entityType: "WebhookEndpoint", entityId: row.id, summary: `Agregó un webhook a ${checked.url.host} (${events.join(", ")})`, security: true },
      req,
    );
    return { id: row.id, secret };
  },

  async setActive(clinicId: string, id: string, active: boolean, actorId: string, req?: Request) {
    const cur = await prisma.webhookEndpoint.findFirst({ where: { id, clinicId }, select: { url: true, active: true } });
    if (!cur) throw new WebhookError(404, "No encontramos ese webhook.");
    if (cur.active === active) return;
    const now = new Date();
    await prisma.$transaction([
      // Al reactivar se parte desde ahora (no se envía lo acumulado mientras estuvo pausado).
      prisma.webhookEndpoint.update({
        where: { id },
        data: active ? { active, consecutiveFailures: 0, disabledReason: null, cursorAppointments: now, cursorPatients: now } : { active, disabledReason: "Pausado por un administrador." },
      }),
      prisma.webhookDelivery.updateMany({ where: { endpointId: id, status: "PENDING" }, data: { status: "FAILED", error: "El destino se pausó." } }),
    ]);
    await AuditService.record(
      { clinicId, actorId, module: "configuracion", action: active ? "webhook_resumed" : "webhook_paused", entityType: "WebhookEndpoint", entityId: id, summary: `${active ? "Reactivó" : "Pausó"} el webhook a ${new URL(cur.url).host}`, security: true },
      req,
    );
  },

  async remove(clinicId: string, id: string, actorId: string, req?: Request) {
    const cur = await prisma.webhookEndpoint.findFirst({ where: { id, clinicId }, select: { url: true } });
    if (!cur) throw new WebhookError(404, "No encontramos ese webhook.");
    await prisma.webhookEndpoint.delete({ where: { id } });
    await AuditService.record(
      { clinicId, actorId, module: "configuracion", action: "webhook_deleted", entityType: "WebhookEndpoint", entityId: id, summary: `Eliminó el webhook a ${new URL(cur.url).host}`, security: true },
      req,
    );
  },

  /** Envía un evento «ping» al tiro y devuelve el resultado (queda en el historial). */
  async test(clinicId: string, id: string) {
    const ep = await prisma.webhookEndpoint.findFirst({ where: { id, clinicId }, select: { id: true, clinicId: true, url: true, secretEnc: true } });
    if (!ep) throw new WebhookError(404, "No encontramos ese webhook.");
    const d = await prisma.webhookDelivery.create({
      data: { endpointId: ep.id, clinicId, event: "ping", payload: { message: "Prueba desde Zensya" }, status: "PENDING", attempts: 0 },
      select: { id: true, event: true, payload: true, createdAt: true },
    });
    const r = await send(ep, d);
    const ok = r.status !== null && r.status >= 200 && r.status < 300;
    await prisma.webhookDelivery.update({
      where: { id: d.id },
      data: { status: ok ? "DELIVERED" : "FAILED", attempts: 1, responseStatus: r.status, error: ok ? null : r.error ?? `Respondió ${r.status}`, deliveredAt: ok ? new Date() : null },
    });
    return { ok, status: r.status, error: ok ? null : r.error ?? `Respondió ${r.status}`, ms: r.ms };
  },

  /** Un ciclo completo (lo llama el cron). */
  async runCycle(now = new Date(), deadlineMs = 40_000) {
    const started = Date.now();
    const scanned = await scan(now);
    const sent = await dispatch(started + deadlineMs);
    const cleaned = await prisma.webhookDelivery.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - KEEP_DAYS * 86_400_000) }, status: { in: ["DELIVERED", "FAILED"] } } });
    return { processed: sent.delivered + sent.failed, failed: sent.failed, detail: { queued: scanned, delivered: sent.delivered, retrying: sent.retrying, paused: sent.paused, cleaned: cleaned.count } };
  },
};

async function scan(now: Date) {
  const until = new Date(now.getTime() - SCAN_LAG_MS);
  const endpoints: EndpointRow[] = await prisma.webhookEndpoint.findMany({
    where: { active: true },
    select: { id: true, clinicId: true, url: true, events: true, secretEnc: true, cursorAppointments: true, cursorPatients: true },
  });
  const allowed = new Map<string, boolean>();
  let queued = 0;
  for (const ep of endpoints) {
    if (!allowed.has(ep.clinicId)) allowed.set(ep.clinicId, hasFeature(await getEntitlements(ep.clinicId), "api_webhooks"));
    if (!allowed.get(ep.clinicId)) continue;
    const rows: Prisma.WebhookDeliveryCreateManyInput[] = [];
    let cursorAppointments = until;
    let cursorPatients = until;

    if (ep.events.some((e) => e.startsWith("appointment.")) && ep.cursorAppointments < until) {
      const found = await prisma.appointment.findMany({
        where: { clinicId: ep.clinicId, updatedAt: { gt: ep.cursorAppointments, lte: until } },
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        take: SCAN_BATCH,
        select: APPOINTMENT_SELECT,
      });
      const { take, cursor } = advanceCursor(found, SCAN_BATCH, until);
      cursorAppointments = cursor;
      for (const a of take) {
        const event = appointmentEvent(a, ep.cursorAppointments);
        if (ep.events.includes(event)) rows.push({ endpointId: ep.id, clinicId: ep.clinicId, event, entityId: a.id, payload: toApiAppointment(a) });
      }
    } else if (ep.cursorAppointments >= until) cursorAppointments = ep.cursorAppointments;

    if (ep.events.some((e) => e.startsWith("patient.")) && ep.cursorPatients < until) {
      const found = await prisma.patient.findMany({
        where: { clinicId: ep.clinicId, updatedAt: { gt: ep.cursorPatients, lte: until } },
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        take: SCAN_BATCH,
        select: PATIENT_SELECT,
      });
      const { take, cursor } = advanceCursor(found, SCAN_BATCH, until);
      cursorPatients = cursor;
      for (const p of take) {
        const event: WebhookEvent = p.createdAt > ep.cursorPatients ? "patient.created" : "patient.updated";
        if (ep.events.includes(event)) rows.push({ endpointId: ep.id, clinicId: ep.clinicId, event, entityId: p.id, payload: toApiPatient(p) });
      }
    } else if (ep.cursorPatients >= until) cursorPatients = ep.cursorPatients;

    await prisma.$transaction([
      ...(rows.length ? [prisma.webhookDelivery.createMany({ data: rows })] : []),
      prisma.webhookEndpoint.update({ where: { id: ep.id }, data: { cursorAppointments, cursorPatients } }),
    ]);
    queued += rows.length;
  }
  return queued;
}

async function send(ep: { url: string; secretEnc: string; clinicId: string }, d: { id: string; event: string; payload: Prisma.JsonValue; createdAt: Date }) {
  const secret = decryptSecret(ep.secretEnc);
  if (!secret) return { status: null, error: "No se pudo leer el secreto del webhook.", ms: 0 };
  const body = JSON.stringify({ id: d.id, type: d.event, createdAt: d.createdAt.toISOString(), clinicId: ep.clinicId, data: d.payload });
  const t = Math.floor(Date.now() / 1000);
  return safePost(ep.url, body, { "Zensya-Event": d.event, "Zensya-Delivery": d.id, "Zensya-Signature": signPayload(secret, body, t) });
}

async function dispatch(deadline: number) {
  const out = { delivered: 0, failed: 0, retrying: 0, paused: 0 };
  const pending = await prisma.webhookDelivery.findMany({
    where: { status: "PENDING", nextAttemptAt: { lte: new Date() }, endpoint: { active: true } },
    orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
    take: 100,
    select: { id: true, event: true, payload: true, createdAt: true, attempts: true, endpoint: { select: { id: true, clinicId: true, url: true, secretEnc: true, consecutiveFailures: true, createdById: true } } },
  });
  const down = new Set<string>();
  const failures = new Map<string, number>();
  for (const d of pending) {
    if (Date.now() > deadline) break;
    const ep = d.endpoint;
    // Si el destino ya falló en este ciclo, el resto espera al próximo (sin gastar 10 s por envío).
    if (down.has(ep.id)) continue;
    const r = await send(ep, d);
    const now = new Date();
    const attempts = d.attempts + 1;
    if (r.status !== null && r.status >= 200 && r.status < 300) {
      out.delivered++;
      failures.set(ep.id, 0);
      await prisma.$transaction([
        prisma.webhookDelivery.update({ where: { id: d.id }, data: { status: "DELIVERED", attempts, responseStatus: r.status, error: null, deliveredAt: now } }),
        prisma.webhookEndpoint.update({ where: { id: ep.id }, data: { consecutiveFailures: 0, lastDeliveryAt: now, lastStatus: r.status } }),
      ]);
      continue;
    }
    down.add(ep.id);
    const retry = nextRetryAt(attempts, now);
    if (retry) out.retrying++;
    else out.failed++;
    const fails = (failures.get(ep.id) ?? ep.consecutiveFailures) + 1;
    failures.set(ep.id, fails);
    const pause = fails >= DISABLE_AFTER_FAILURES;
    const error = (r.error ?? `Respondió ${r.status}`).slice(0, 300);
    await prisma.$transaction([
      prisma.webhookDelivery.update({ where: { id: d.id }, data: { status: retry ? "PENDING" : "FAILED", attempts, responseStatus: r.status, error, nextAttemptAt: retry ?? now } }),
      prisma.webhookEndpoint.update({
        where: { id: ep.id },
        data: { consecutiveFailures: fails, lastDeliveryAt: now, lastStatus: r.status, ...(pause ? { active: false, disabledReason: `Se pausó solo tras ${fails} fallos seguidos. Último error: ${error}` } : {}) },
      }),
    ]);
    if (pause) {
      out.paused++;
      await prisma.webhookDelivery.updateMany({ where: { endpointId: ep.id, status: "PENDING" }, data: { status: "FAILED", error: "El destino se pausó." } });
      await InternalAlertsService.createAndDispatch({
        origin: "webhooks",
        clinicId: ep.clinicId,
        // Sin actor humano: figura quien creó el webhook, que también recibe el aviso.
        actorUserId: ep.createdById,
        actorRole: "ADMIN",
        includeActor: true,
        title: "Se pausó un webhook",
        message: `El webhook a ${new URL(ep.url).host} falló ${fails} veces seguidas y se pausó. Revísalo en Configuración › API y webhooks.`,
        referenceType: "WEBHOOK",
        referenceId: ep.id,
        targetRoles: ["ADMIN"],
        dispatchEmail: true,
      }).catch(() => undefined);
    }
  }
  return out;
}
