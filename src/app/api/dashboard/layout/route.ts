import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_LAYOUTS, layoutSchema, normalizeWidget, readLayout, type DashboardLayout } from "@/lib/dashboard/catalog";
import { requireClinicSession } from "@/server/auth/requireSession";
import { LAYOUT_FIELD, canSeeMetric, requireDashboard, scopeOf } from "@/server/dashboard/scope";
import { mapErrorToHttpStatus } from "@/server/fhir/r4/response";

export const dynamic = "force-dynamic";

/**
 * Diseño de un panel personalizable, por persona y sede (ClinicMembership):
 * ?scope=clinica (Vista general, dashboardLayout) o ?scope=crm (Inicio del CRM, crmDashboardLayout).
 * GET devuelve el guardado o el diseño por defecto; PUT lo reemplaza; DELETE vuelve al de defecto.
 * En el CRM, cada persona solo ve y guarda los widgets de los módulos que tiene.
 */

function errorResponse(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  const status = mapErrorToHttpStatus(message);
  if (status >= 500) console.error("Error en el diseño del panel:", error);
  return NextResponse.json({ ok: false, error: message }, { status });
}

export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const scope = scopeOf(req);
    requireDashboard(session, scope);
    const [membership, clinic] = await Promise.all([
      prisma.clinicMembership.findUnique({
        where: { userId_clinicId: { userId: session.userId, clinicId: session.clinicId } },
        select: { dashboardLayout: true, crmDashboardLayout: true },
      }),
      prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { name: true } }),
    ]);
    const saved = membership?.[LAYOUT_FIELD[scope]] ?? null;
    // Los diseños de la grilla de 4 columnas (versiones 1 a 3) se convierten a la rejilla de 12.
    const layout = (saved && readLayout(saved)) || DEFAULT_LAYOUTS[scope];
    const visible = { ...layout, widgets: layout.widgets.filter((w) => canSeeMetric(session, scope, w.metric)) };
    return NextResponse.json({ ok: true, data: { layout: visible, isDefault: !saved, clinicName: clinic?.name ?? "" } });
  } catch (error) {
    return errorResponse(error, "No se pudo cargar el diseño del panel.");
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    const scope = scopeOf(req);
    requireDashboard(session, scope);
    const body = await req.json().catch(() => null);
    // Una pestaña abierta antes de pasar a la rejilla de 12 columnas puede mandar un diseño viejo: se convierte.
    const isOld = body && typeof body === "object" && (body as { version?: unknown }).version !== 4;
    const parsed = layoutSchema.safeParse(isOld ? readLayout(body) : body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "El diseño del panel no es válido." }, { status: 400 });
    }
    const layout: DashboardLayout = {
      ...parsed.data,
      widgets: parsed.data.widgets.filter((w) => canSeeMetric(session, scope, w.metric)).map(normalizeWidget),
    };
    const updated = await prisma.clinicMembership.updateMany({
      where: { userId: session.userId, clinicId: session.clinicId },
      data: { [LAYOUT_FIELD[scope]]: layout },
    });
    if (!updated.count) {
      return NextResponse.json({ ok: false, error: "No perteneces a esta sede, así que el diseño no se puede guardar." }, { status: 403 });
    }
    return NextResponse.json({ ok: true, data: { layout } });
  } catch (error) {
    return errorResponse(error, "No se pudo guardar el diseño del panel.");
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await requireClinicSession();
    const scope = scopeOf(req);
    requireDashboard(session, scope);
    await prisma.clinicMembership.updateMany({
      where: { userId: session.userId, clinicId: session.clinicId },
      data: { [LAYOUT_FIELD[scope]]: Prisma.DbNull },
    });
    const layout = DEFAULT_LAYOUTS[scope];
    return NextResponse.json({ ok: true, data: { layout: { ...layout, widgets: layout.widgets.filter((w) => canSeeMetric(session, scope, w.metric)) } } });
  } catch (error) {
    return errorResponse(error, "No se pudo restablecer el panel.");
  }
}
