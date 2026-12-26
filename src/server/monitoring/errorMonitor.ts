import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { errorFingerprint, errorSummary, scrubText } from "@/server/monitoring/scrub";

/**
 * P1 #9 · Monitoreo de errores sin proveedor externo.
 *
 * `reportError` es la única entrada: limpia el error (scrub.ts), lo agrupa por huella y lo suma en `ErrorEvent`.
 * Se ve en Super-admin › Sistema. Si `ERROR_ALERT_EMAIL` está definida, avisa por correo la primera vez que
 * aparece un error (o cuando vuelve uno marcado como resuelto). Para enviar además a Sentry u otro servicio,
 * se agrega otro destino en `SINKS` sin tocar a quien reporta.
 * Nunca lanza: si el registro falla, queda en el log del servidor y la respuesta sigue su curso.
 */

export type ErrorSource = "api" | "client" | "cron" | "server";
export type ErrorContext = { source: ErrorSource; route?: string | null; status?: number | null; clinicId?: string | null };
export type ErrorRecord = { fingerprint: string; source: ErrorSource; name: string; message: string; stack: string | null; route: string | null; status: number | null; clinicId: string | null };
type Sink = (record: ErrorRecord) => Promise<void>;

const MAX_WRITES_PER_MINUTE = 60;
let windowStart = 0;
let writes = 0;

function allowWrite(now: number) {
  if (now - windowStart > 60_000) {
    windowStart = now;
    writes = 0;
  }
  writes++;
  return writes <= MAX_WRITES_PER_MINUTE;
}

let alertsWindow = 0;
let alertsSent = 0;

async function databaseSink(record: ErrorRecord) {
  const rows = await prisma.$queryRaw<Array<{ inserted: boolean; reopened: boolean | null }>>`
    WITH prev AS (SELECT "resolvedAt" FROM "ErrorEvent" WHERE "fingerprint" = ${record.fingerprint})
    INSERT INTO "ErrorEvent" ("id", "fingerprint", "source", "name", "message", "stack", "route", "status", "clinicId", "count", "firstSeenAt", "lastSeenAt")
    VALUES (${`err_${record.fingerprint.slice(0, 20)}`}, ${record.fingerprint}, ${record.source}, ${record.name}, ${record.message}, ${record.stack},
            ${record.route}, ${record.status}, ${record.clinicId}, 1, NOW(), NOW())
    ON CONFLICT ("fingerprint") DO UPDATE SET
      "count" = "ErrorEvent"."count" + 1,
      "lastSeenAt" = NOW(),
      "message" = EXCLUDED."message",
      "stack" = COALESCE(EXCLUDED."stack", "ErrorEvent"."stack"),
      "status" = EXCLUDED."status",
      "clinicId" = COALESCE(EXCLUDED."clinicId", "ErrorEvent"."clinicId"),
      "resolvedAt" = NULL
    RETURNING (xmax = 0) AS "inserted", (SELECT "resolvedAt" IS NOT NULL FROM prev) AS "reopened"`;
  // Aviso la primera vez que aparece o cuando vuelve uno que estaba marcado como resuelto.
  if (rows[0]?.inserted === true || rows[0]?.reopened === true) await maybeAlert(record, rows[0]?.reopened === true);
}

async function maybeAlert(record: ErrorRecord, reopened: boolean) {
  const to = process.env.ERROR_ALERT_EMAIL?.trim();
  if (!to) return;
  const now = Date.now();
  if (now - alertsWindow > 60 * 60_000) {
    alertsWindow = now;
    alertsSent = 0;
  }
  if (++alertsSent > 10) return;
  const { sendEmail } = await import("@/server/notifications/email");
  await sendEmail({
    origin: "monitor",
    to,
    subject: `[Zensya] ${reopened ? "Volvió un error" : "Error nuevo"}: ${record.name}`,
    text: [
      `${reopened ? "Volvió un error que estaba marcado como resuelto" : "Apareció un error nuevo"} (${record.source}${record.route ? ` · ${record.route}` : ""}).`,
      "",
      record.message,
      "",
      record.stack ?? "",
      "",
      "Detalle y repeticiones: Super-admin › Sistema › Errores.",
    ].join("\n"),
  });
}

const SINKS: Sink[] = [databaseSink];

export function buildErrorRecord(error: unknown, ctx: ErrorContext): ErrorRecord {
  const summary = errorSummary(error);
  const route = ctx.route ? scrubText(ctx.route, 160) : null;
  return {
    fingerprint: errorFingerprint({ source: ctx.source, name: summary.name, message: summary.message, route, stack: summary.stack }),
    source: ctx.source,
    name: summary.name,
    message: summary.message,
    stack: summary.stack,
    route,
    status: ctx.status ?? null,
    clinicId: ctx.clinicId ?? null,
  };
}

/** Registra un error inesperado. No esperar el resultado no rompe nada: nunca lanza. */
export async function reportError(error: unknown, ctx: ErrorContext): Promise<void> {
  try {
    const record = buildErrorRecord(error, ctx);
    console.error(`[error:${record.source}] ${record.name}: ${record.message}${record.route ? ` (${record.route})` : ""}`);
    if (!allowWrite(Date.now())) return;
    await Promise.all(SINKS.map((sink) => sink(record).catch((e) => console.error("[monitor] no se pudo registrar el error", e instanceof Error ? e.message.split("\n")[0] : e))));
  } catch {
    // El monitoreo nunca corta la respuesta.
  }
}

/**
 * Guarda el error antes de responder. En el servidor el proceso se congela apenas sale la respuesta, así que un
 * registro «en segundo plano» casi nunca alcanzaba a escribirse. Con tope, para no dejar a nadie esperando.
 */
export async function reportErrorNow(error: unknown, ctx: ErrorContext, maxMs = 1_500): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([reportError(error, ctx), new Promise<void>((done) => { timer = setTimeout(done, maxMs); })]);
  clearTimeout(timer);
}

/** Ruta del pedido en curso, si se puede saber (Vercel manda x-matched-path). */
export async function currentRoute(): Promise<string | null> {
  try {
    const h = await headers();
    return h.get("x-matched-path") || h.get("x-invoke-path") || null;
  } catch {
    return null;
  }
}

export type ErrorEventView = {
  id: string;
  source: string;
  name: string;
  message: string;
  route: string | null;
  status: number | null;
  stack: string | null;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
};

export async function listErrorEvents(options: { days?: number; take?: number } = {}): Promise<ErrorEventView[]> {
  const since = new Date(Date.now() - (options.days ?? 14) * 86_400_000);
  const rows = await prisma.errorEvent.findMany({ where: { lastSeenAt: { gte: since } }, orderBy: [{ resolvedAt: { sort: "asc", nulls: "first" } }, { lastSeenAt: "desc" }], take: options.take ?? 50 });
  return rows.map((r) => ({
    id: r.id,
    source: r.source,
    name: r.name,
    message: r.message,
    route: r.route,
    status: r.status,
    stack: r.stack,
    count: r.count,
    firstSeenAt: r.firstSeenAt.toISOString(),
    lastSeenAt: r.lastSeenAt.toISOString(),
    resolvedAt: r.resolvedAt?.toISOString() ?? null,
  }));
}

export async function setErrorResolved(id: string, resolved: boolean) {
  const res = await prisma.errorEvent.updateMany({ where: { id }, data: { resolvedAt: resolved ? new Date() : null } });
  return res.count > 0;
}
