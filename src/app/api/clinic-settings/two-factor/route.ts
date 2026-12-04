import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { apiError } from "@/server/http/apiError";
import { AuditService } from "@/server/audit/AuditService";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

/**
 * PS06 · Configuración › Seguridad › «Exigir 2FA a administración».
 * GET: si está exigido y cuántas cuentas de Administración de la sede aún no lo tienen.
 * PATCH { require2faForAdmins }: solo Administración. Para encenderlo, quien lo hace debe tener su 2FA activo
 * (así no se deja fuera a sí misma). Rige desde el próximo ingreso de cada persona. Queda en el historial.
 */
async function summary(clinicId: string) {
  const [settings, admins] = await Promise.all([
    prisma.clinicSettings.findUnique({ where: { clinicId }, select: { require2faForAdmins: true } }),
    prisma.user.findMany({
      where: { role: "ADMIN", status: "ACTIVE", isSuperAdmin: false, clinicMemberships: { some: { clinicId, status: "ACTIVE" } } },
      select: { totp: { select: { enabledAt: true } } },
    }),
  ]);
  return {
    require2faForAdmins: settings?.require2faForAdmins === true,
    admins: admins.length,
    adminsWithout2fa: admins.filter((a) => !a.totp?.enabledAt).length,
  };
}

export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    return NextResponse.json({ ok: true, ...(await summary(session.clinicId)) });
  } catch (error) {
    return apiError(error, "No se pudo cargar la configuración.");
  }
}

const patchSchema = z.object({ require2faForAdmins: z.boolean() }).strict();

export async function PATCH(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    const parsed = patchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const value = parsed.data.require2faForAdmins;

    if (value) {
      const own = await prisma.userTotp.findUnique({ where: { userId: session.userId }, select: { enabledAt: true } });
      if (!own?.enabledAt) {
        return NextResponse.json(
          { ok: false, error: "Activa primero tu propio segundo factor en Mi cuenta › Seguridad; después podrás exigirlo al resto." },
          { status: 409 },
        );
      }
    }

    await prisma.clinicSettings.upsert({
      where: { clinicId: session.clinicId },
      create: { clinicId: session.clinicId, require2faForAdmins: value },
      update: { require2faForAdmins: value },
    });
    await AuditService.record(
      {
        clinicId: session.clinicId,
        actorId: session.userId,
        module: "configuracion",
        action: "settings_changed",
        security: true,
        summary: value ? "Exigió el segundo factor (2FA) a Administración" : "Dejó de exigir el segundo factor (2FA) a Administración",
      },
      req,
    );
    return NextResponse.json({ ok: true, ...(await summary(session.clinicId)) });
  } catch (error) {
    return apiError(error, "No se pudo guardar la configuración.");
  }
}
