import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { AuditService } from "@/server/audit/AuditService";
import { FACTORY_LAYOUT, availableWidgets, layoutSchema, readLayout, type PanelLayout } from "@/lib/reception/widgets";

export const dynamic = "force-dynamic";

/**
 * Panel de inicio de cada persona en cada sede (ClinicMembership.receptionLayout).
 * Orden: el mío -> el de la clínica (ClinicSettings.receptionDefaultLayout) -> el de fábrica.
 * Con ?scope=clinic el Administrador lee, guarda o borra el panel por defecto de la clínica.
 */
const isAdmin = (s: { role: string; isSuperAdmin?: boolean }) => s.role === "ADMIN" || s.isSuperAdmin === true;
const clinicScope = (req: Request) => new URL(req.url).searchParams.get("scope") === "clinic";

async function resolve(session: Awaited<ReturnType<typeof requireClinicSession>>) {
  const [membership, settings] = await Promise.all([
    prisma.clinicMembership.findUnique({ where: { userId_clinicId: { userId: session.userId, clinicId: session.clinicId } }, select: { receptionLayout: true } }),
    prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { receptionDefaultLayout: true } }),
  ]);
  const mine = membership?.receptionLayout ? readLayout(membership.receptionLayout, session) : null;
  const clinic = settings?.receptionDefaultLayout ? readLayout(settings.receptionDefaultLayout, session) : null;
  const factory = readLayout(FACTORY_LAYOUT, session) ?? { version: 1 as const, widgets: [] };
  return { mine, clinic, factory };
}

export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const { mine, clinic, factory } = await resolve(session);
    if (clinicScope(req)) {
      if (!isAdmin(session)) throw new Error("Acceso denegado.");
      return NextResponse.json({ ok: true, data: { layout: clinic ?? factory, source: clinic ? "clinic" : "factory", hasClinicDefault: Boolean(clinic), canSetClinicDefault: true, available: availableWidgets(session).map((w) => w.key) } });
    }
    const layout: PanelLayout = mine ?? clinic ?? factory;
    return NextResponse.json({ ok: true, data: { layout, source: mine ? "mine" : clinic ? "clinic" : "factory", hasClinicDefault: Boolean(clinic), canSetClinicDefault: isAdmin(session), available: availableWidgets(session).map((w) => w.key) } });
  } catch (error) {
    return apiError(error, "No se pudo cargar tu panel.");
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    const parsed = layoutSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "El panel no es válido." }, { status: 400 });
    // Se guarda solo lo que la persona puede usar: nadie se agrega un widget sin permiso.
    const clean = readLayout(parsed.data, session);
    if (!clean) return NextResponse.json({ ok: false, error: "El panel no es válido." }, { status: 400 });
    const layout: PanelLayout = clean;
    const json = clean as unknown as Prisma.InputJsonValue;
    if (clinicScope(req)) {
      if (!isAdmin(session)) throw new Error("Acceso denegado.");
      await prisma.clinicSettings.upsert({ where: { clinicId: session.clinicId }, create: { clinicId: session.clinicId, receptionDefaultLayout: json }, update: { receptionDefaultLayout: json } });
      await AuditService.log("reception.layout.clinic-default", session.userId, `clinic=${session.clinicId} widgets=${layout.widgets.length}`);
    } else {
      const updated = await prisma.clinicMembership.updateMany({ where: { userId: session.userId, clinicId: session.clinicId }, data: { receptionLayout: json } });
      if (!updated.count) throw new Error("Acceso denegado.");
    }
    return NextResponse.json({ ok: true, data: { layout } });
  } catch (error) {
    return apiError(error, "No se pudo guardar el panel.");
  }
}

/** Restablecer: borra el mío (vuelve al de la clínica o de fábrica). Con ?scope=clinic, borra el de la clínica. */
export async function DELETE(req: Request) {
  try {
    const session = await requireClinicSession();
    if (clinicScope(req)) {
      if (!isAdmin(session)) throw new Error("Acceso denegado.");
      await prisma.clinicSettings.updateMany({ where: { clinicId: session.clinicId }, data: { receptionDefaultLayout: Prisma.DbNull } });
    } else {
      await prisma.clinicMembership.updateMany({ where: { userId: session.userId, clinicId: session.clinicId }, data: { receptionLayout: Prisma.DbNull } });
    }
    const { mine, clinic, factory } = await resolve(session);
    return NextResponse.json({ ok: true, data: { layout: mine ?? clinic ?? factory, source: mine ? "mine" : clinic ? "clinic" : "factory" } });
  } catch (error) {
    return apiError(error, "No se pudo restablecer el panel.");
  }
}
