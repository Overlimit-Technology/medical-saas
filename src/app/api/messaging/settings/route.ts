import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import { TEMPLATE_CATALOG } from "@/server/messaging/catalog";
import { ensureCatalog, refreshQuality, submitTemplate, syncTemplateStatuses } from "@/server/messaging/templates";

export const dynamic = "force-dynamic";

/** PS12 · Configuración › Comunicaciones › Mensajería (solo Administración). */
async function snapshot(clinicId: string) {
  const [connection, templates, settings, last30] = await Promise.all([
    prisma.metaConnection.findFirst({
      where: { clinicId, channel: "WHATSAPP", status: { in: ["CONNECTED", "ERROR", "PENDING"] } },
      orderBy: { createdAt: "asc" },
      select: { status: true, displayPhoneNumber: true, verifiedName: true, qualityRating: true, messagingLimitTier: true, qualityCheckedAt: true, lastError: true },
    }),
    ensureCatalog(clinicId),
    prisma.clinicSettings.findUnique({ where: { clinicId }, select: { crmQuietStart: true, crmQuietEnd: true, reminderHoursBefore: true } }),
    prisma.outboundMessage.groupBy({ by: ["channel", "status"], where: { clinicId, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }, _count: { _all: true } }),
  ]);
  return {
    connection,
    reminderHoursBefore: settings?.reminderHoursBefore ?? 24,
    quietHours: settings?.crmQuietStart && settings?.crmQuietEnd ? { start: settings.crmQuietStart, end: settings.crmQuietEnd } : null,
    templates: TEMPLATE_CATALOG.map((cat) => {
      const row = templates.find((t) => t.key === cat.key);
      return {
        key: cat.key,
        name: cat.name,
        label: cat.label,
        body: cat.body,
        variables: cat.variables,
        transactional: cat.transactional,
        status: row?.status ?? "NOT_SUBMITTED",
        rejectedReason: row?.rejectedReason ?? null,
        statusAt: row?.statusAt ?? null,
      };
    }),
    stats: last30.map((r) => ({ channel: r.channel, status: r.status, count: r._count._all })),
  };
}

export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    return NextResponse.json({ ok: true, ...(await snapshot(session.clinicId)) });
  } catch (error) {
    return apiError(error, "No se pudo cargar la mensajería.");
  }
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sync") }),
  z.object({ action: z.literal("quality") }),
  z.object({ action: z.literal("submit"), key: z.string().min(1).max(60) }),
  // PA02 · Con cuántas horas de anticipación sale el recordatorio de cita (24 = «el día anterior»).
  z.object({ action: z.literal("reminder"), hours: z.union([z.literal(2), z.literal(4), z.literal(12), z.literal(24), z.literal(48), z.literal(72)]) }),
]);

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const parsed = actionSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const input = parsed.data;
    if (input.action === "sync") await syncTemplateStatuses(session.clinicId);
    else if (input.action === "quality") await refreshQuality(session.clinicId);
    else if (input.action === "reminder") {
      await prisma.clinicSettings.upsert({
        where: { clinicId: session.clinicId },
        create: { clinicId: session.clinicId, reminderHoursBefore: input.hours },
        update: { reminderHoursBefore: input.hours },
      });
      await AuditService.record(
        { clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action: "reminder_hours_updated", entityType: "clinic_settings", entityId: session.clinicId, summary: `Recordatorio de cita: ${input.hours} horas antes` },
        req,
      );
    } else {
      await submitTemplate(session.clinicId, input.key);
      await AuditService.record(
        { clinicId: session.clinicId, actorId: session.userId, module: "configuracion", action: "template_submitted", entityType: "whatsapp_template", entityId: input.key, summary: `Envió a revisión de Meta la plantilla ${input.key}` },
        req,
      );
    }
    return NextResponse.json({ ok: true, ...(await snapshot(session.clinicId)) });
  } catch (error) {
    return apiError(error, "No se pudo actualizar la mensajería.");
  }
}
