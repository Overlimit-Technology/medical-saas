import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { isRateLimitedShared } from "@/server/rateLimit/sharedRateLimit";
import { AdverseEventError, AdverseEventsService, incidentsEnabled } from "@/server/quality/AdverseEventsService";
import { AE_CATEGORIES, AE_SEVERITIES, AE_STATUSES } from "@/lib/quality/adverseEvents";
import { chileLocalToDate } from "@/lib/chileTime";

export const dynamic = "force-dynamic";

const keys = <T extends readonly { key: string }[]>(list: T) => list.map((x) => x.key) as [T[number]["key"], ...T[number]["key"][]];

const reportSchema = z.object({
  occurredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  occurredTime: z.string().regex(/^\d{2}:\d{2}$/),
  category: z.enum(keys(AE_CATEGORIES)),
  severity: z.enum(keys(AE_SEVERITIES)),
  description: z.string().trim().min(10, "Describe qué pasó (al menos 10 letras).").max(4000),
  immediateActions: z.string().trim().max(2000).nullable().optional(),
  place: z.string().trim().max(120).nullable().optional(),
  patientId: z.string().trim().min(1).max(40).nullable().optional(),
  patientInformed: z.boolean().optional(),
});

/** GET · GC06: el administrador ve todos los eventos; el resto, solo los que notificó. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    if (!(await incidentsEnabled(session.clinicId))) return NextResponse.json({ ok: true, enabled: false, canManage: session.role === "ADMIN", items: [], summary: null });
    await requireFeature(session.clinicId, "adverse_events");
    const url = new URL(req.url);
    const status = AE_STATUSES.find((s) => s.key === url.searchParams.get("status"))?.key ?? null;
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const isAdmin = session.role === "ADMIN";
    const data = await AdverseEventsService.list(session.clinicId, {
      status,
      from: from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? chileLocalToDate(from, "00:00") : undefined,
      to: to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? chileLocalToDate(to, "23:59") : undefined,
      reportedById: isAdmin ? null : session.userId,
    });
    return NextResponse.json({ ok: true, enabled: true, canManage: isAdmin, ...data });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los incidentes.");
  }
}

/** POST · cualquiera del equipo puede notificar un evento adverso. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    await requireFeature(session.clinicId, "adverse_events");
    if (!(await incidentsEnabled(session.clinicId))) throw new AdverseEventError("El registro de incidentes está apagado. Lo enciende Administración en Configuración.", 409);
    if (await isRateLimitedShared(`adverse-event:${session.userId}`, 60 * 60_000, 20)) {
      return NextResponse.json({ ok: false, error: "Demasiadas notificaciones seguidas. Espera un momento." }, { status: 429 });
    }
    const parsed = reportSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los datos del evento." }, { status: 400 });
    }
    const d = parsed.data;
    const event = await AdverseEventsService.report(
      { clinicId: session.clinicId, userId: session.userId, role: session.role },
      {
        occurredAt: chileLocalToDate(d.occurredDate, d.occurredTime),
        category: d.category,
        severity: d.severity,
        description: d.description,
        immediateActions: d.immediateActions ?? null,
        place: d.place ?? null,
        patientId: d.patientId ?? null,
        patientInformed: d.patientInformed ?? false,
      },
      req,
    );
    return NextResponse.json({ ok: true, event }, { status: 201 });
  } catch (error) {
    if (error instanceof AdverseEventError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo anotar el incidente.");
  }
}
