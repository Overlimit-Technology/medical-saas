/**
 * Historial de actividades de una sede: lee los eventos de AuditLog y la actividad de los interesados
 * del pipeline (CrmLeadActivity), cada uno guardado una sola vez en su tabla. Aquí solo se juntan para
 * leer, filtrar y exportar: no se copia ni se reescribe nada.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AUDIT_MODULES, MODULE_LABEL, actionLabel, deviceLabel, moduleOfLegacyEvent, type AuditModule, type AuditRow } from "@/lib/audit/catalog";

export type AuditFilters = {
  actorId?: string | null;
  module?: AuditModule | null;
  action?: string | null;
  /** YYYY-MM-DD, en hora de Chile. */
  from?: string | null;
  to?: string | null;
  q?: string | null;
  securityOnly?: boolean;
};

type RawRow = {
  id: string;
  at: Date;
  actorId: string | null;
  actorName: string | null;
  module: string | null;
  action: string | null;
  event: string;
  summary: string | null;
  entityType: string | null;
  entityId: string | null;
  ip: string | null;
  userAgent: string | null;
  security: boolean;
  fromValue: string | null;
  toValue: string | null;
  leadName: string | null;
};

const CHILE = "America/Santiago";

function leadSummary(r: RawRow) {
  const who = r.leadName || "un interesado";
  switch (r.action) {
    case "moved":
      return `Movió a ${who}${r.fromValue ? ` de «${r.fromValue}»` : ""} a «${r.toValue ?? "otra etapa"}»`;
    case "created":
      return `Creó a ${who}${r.toValue ? ` (${r.toValue})` : ""}`;
    case "converted":
      return `${who} pasó a paciente${r.toValue ? `: ${r.toValue}` : ""}`;
    case "merged":
      return `${who}: ${r.toValue ?? "fusión de contactos"}`;
    default:
      return `${actionLabel(r.action ?? "")} · ${who}${r.toValue ? `: ${r.toValue}` : ""}`;
  }
}

function toRow(r: RawRow): AuditRow {
  const isLead = r.entityType === "lead" && r.module === "pipeline" && r.id.startsWith("lead:");
  const mod = (r.module && (AUDIT_MODULES as readonly string[]).includes(r.module) ? r.module : moduleOfLegacyEvent(r.event)) as AuditModule | null;
  const action = r.action ?? r.event;
  return {
    id: r.id,
    at: r.at.toISOString(),
    actorId: r.actorId,
    actorName: r.actorName || "Sistema",
    module: mod,
    action,
    actionLabel: actionLabel(action),
    summary: isLead ? leadSummary(r) : r.summary || actionLabel(action),
    entityType: r.entityType,
    entityId: r.entityId,
    ip: r.ip,
    device: deviceLabel(r.userAgent),
    security: r.security,
  };
}

function where(clinicId: string, f: AuditFilters) {
  const parts: Prisma.Sql[] = [Prisma.sql`t."clinicId" = ${clinicId}`];
  if (f.actorId) parts.push(Prisma.sql`t."actorId" = ${f.actorId}`);
  if (f.module) parts.push(Prisma.sql`t."module" = ${f.module}`);
  if (f.action) parts.push(Prisma.sql`t."action" = ${f.action}`);
  if (f.securityOnly) parts.push(Prisma.sql`t."security" = true`);
  if (f.from) parts.push(Prisma.sql`t."at" >= (${f.from}::date)::timestamp AT TIME ZONE ${CHILE}`);
  if (f.to) parts.push(Prisma.sql`t."at" < ((${f.to}::date + 1)::timestamp AT TIME ZONE ${CHILE})`);
  if (f.q?.trim()) {
    const like = `%${f.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    parts.push(Prisma.sql`t."haystack" ILIKE ${like}`);
  }
  return Prisma.join(parts, " AND ");
}

/** Las dos fuentes con las mismas columnas. */
function source(clinicId: string) {
  return Prisma.sql`
    SELECT a."id", a."occurredAt" AS "at", a."clinicId", a."actorId", a."actorName", a."module", a."action", a."event",
           a."summary", a."entityType", a."entityId", a."ip", a."userAgent", a."security",
           NULL::text AS "fromValue", NULL::text AS "toValue", NULL::text AS "leadName",
           concat_ws(' ', a."summary", a."actorName", a."event", a."detail", a."ip") AS "haystack"
      FROM "AuditLog" a
     WHERE a."clinicId" = ${clinicId}
    UNION ALL
    SELECT 'lead:' || x."id", x."createdAt", l."clinicId", x."userId", x."userName", 'pipeline', x."type", 'pipeline.' || x."type",
           NULL, 'lead', l."id", NULL, NULL, false,
           x."fromValue", x."toValue", l."name",
           concat_ws(' ', l."name", x."fromValue", x."toValue", x."userName", x."type")
      FROM "CrmLeadActivity" x
      JOIN "CrmLead" l ON l."id" = x."leadId"
     WHERE l."clinicId" = ${clinicId}`;
}

export async function listAudit(clinicId: string, filters: AuditFilters, page: { limit: number; offset: number }) {
  const rows = await prisma.$queryRaw<RawRow[]>`
    SELECT * FROM (${source(clinicId)}) t
     WHERE ${where(clinicId, filters)}
     ORDER BY t."at" DESC, t."id" DESC
     LIMIT ${page.limit + 1} OFFSET ${page.offset}`;
  return { rows: rows.slice(0, page.limit).map(toRow), hasMore: rows.length > page.limit };
}

/** Personas que aparecen en el historial de la sede (para el filtro). */
export async function auditActors(clinicId: string) {
  const rows = await prisma.$queryRaw<Array<{ actorId: string; actorName: string | null }>>`
    SELECT DISTINCT ON (t."actorId") t."actorId", t."actorName"
      FROM (${source(clinicId)}) t
     WHERE t."actorId" IS NOT NULL
     ORDER BY t."actorId", t."at" DESC`;
  return rows.map((r) => ({ id: r.actorId, name: r.actorName || "Sin nombre" })).sort((a, b) => a.name.localeCompare(b.name, "es"));
}

const csvCell = (value: string | null | undefined) => {
  const s = (value ?? "").replace(/\r?\n/g, " ");
  // Evita que una planilla interprete el texto como fórmula.
  const safe = /^[=+\-@\t]/.test(s) ? `'${s}` : s;
  return /[";,]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** CSV con separador ";" (Excel en español). Hasta 20.000 filas por exportación. */
export async function exportAuditCsv(clinicId: string, filters: AuditFilters) {
  const { rows } = await listAudit(clinicId, filters, { limit: 20_000, offset: 0 });
  const fmt = new Intl.DateTimeFormat("es-CL", { timeZone: CHILE, dateStyle: "short", timeStyle: "medium", hourCycle: "h23" });
  const header = ["Fecha", "Persona", "Módulo", "Acción", "Detalle", "IP", "Equipo", "Seguridad"];
  const lines = rows.map((r) =>
    [fmt.format(new Date(r.at)), r.actorName, r.module ? MODULE_LABEL[r.module] : "", r.actionLabel, r.summary, r.ip, r.device, r.security ? "Sí" : ""].map(csvCell).join(";")
  );
  return { csv: "﻿" + [header.join(";"), ...lines].join("\r\n"), count: rows.length };
}
