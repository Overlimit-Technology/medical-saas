import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import { DOCTOR_FILTERABLE, MAX_WIDGETS, STAGE_FILTERABLE } from "@/lib/dashboard/catalog";
import { PERIODS, resolvePeriod, type PeriodKey } from "@/lib/dashboard/period";
import { requireClinicSession, type SessionContext } from "@/server/auth/requireSession";
import { computeMetrics } from "@/server/dashboard/DashboardMetrics";
import { canSeeMetric, requireDashboard, scopeOf } from "@/server/dashboard/scope";
import { mapErrorToHttpStatus } from "@/server/fhir/r4/response";

export const dynamic = "force-dynamic";

const ID = /^[\w-]{1,60}$/;

/** Otra sede solo si la persona pertenece a ella (y es admin allí si el panel es de Clínica). */
async function resolveClinic(session: SessionContext, wanted: string | null) {
  if (!wanted || wanted === session.clinicId) return session.clinicId;
  if (!ID.test(wanted)) throw new Error("Sede no válida.");
  const member = await prisma.clinicMembership.findFirst({ where: { userId: session.userId, clinicId: wanted, status: "ACTIVE" }, select: { id: true } });
  if (!member && !session.isSuperAdmin) throw new Error("Acceso denegado: no perteneces a esa sede.");
  return wanted;
}

/**
 * Datos de los widgets de un panel personalizable.
 * GET /api/dashboard/widgets?scope=crm&period=month&offset=0&metrics=appointments,revenue[&sede=&profesional=&etapa=]
 * Devuelve el periodo resuelto (fechas, nombre y tramos) y el resultado de cada metrica. Los filtros
 * solo se aplican a las metricas que los admiten; las metricas que la persona no puede ver se omiten.
 */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const scope = scopeOf(req);
    requireDashboard(session, scope);

    const url = new URL(req.url);
    const periodParam = url.searchParams.get("period") ?? "month";
    if (!PERIODS.includes(periodParam as PeriodKey)) {
      return NextResponse.json({ ok: false, error: "Periodo no válido." }, { status: 400 });
    }
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const ids = Array.from(
      new Set((url.searchParams.get("metrics") ?? "").split(",").map((s) => s.trim()).filter(Boolean))
    )
      .filter((id) => canSeeMetric(session, scope, id))
      .slice(0, MAX_WIDGETS);

    const doctorId = url.searchParams.get("profesional");
    const stageId = url.searchParams.get("etapa");
    if ((doctorId && !ID.test(doctorId)) || (stageId && !ID.test(stageId))) {
      return NextResponse.json({ ok: false, error: "Filtro no válido." }, { status: 400 });
    }
    const clinicId = await resolveClinic(session, url.searchParams.get("sede"));
    const filters = {
      doctorId: doctorId && ids.every((id) => DOCTOR_FILTERABLE.has(id)) ? doctorId : null,
      stageId: stageId && ids.every((id) => STAGE_FILTERABLE.has(id)) ? stageId : null,
    };

    const range = resolvePeriod(periodParam as PeriodKey, offset, chileDateString(new Date()));
    const metrics = await computeMetrics(clinicId, range, ids, new Date(), filters, session.userId);

    return NextResponse.json({
      ok: true,
      data: {
        period: { key: range.key, offset: range.offset, label: range.label, start: range.start, end: range.end },
        metrics,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudieron cargar los datos del panel.";
    const status = mapErrorToHttpStatus(message);
    if (status >= 500) console.error("Error fetching dashboard widgets:", error);
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
