import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { AuditService } from "@/server/audit/AuditService";
import { lockedUntilFor, resetLoginCounter } from "@/server/auth/loginRateLimit";
import { formatChile } from "@/lib/chileTime";

export const dynamic = "force-dynamic";

/**
 * Seguridad de acceso de una persona del equipo (Configuración › Equipo › detalle).
 * GET: si el ingreso está bloqueado por intentos fallidos (PS07).
 * POST { action: "unlock" }: desbloquea el ingreso. Solo Administración; queda en el historial.
 * Una persona que no es de la sede responde 404.
 */
async function findMember(id: string, clinicId: string) {
  return prisma.user.findFirst({
    where: { id, isSuperAdmin: false, clinicMemberships: { some: { clinicId, status: "ACTIVE" } } },
    select: { id: true, email: true, lockedUntil: true, profile: { select: { firstName: true, lastName: true } } },
  });
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    const user = await findMember(params.id, session.clinicId);
    if (!user) return NextResponse.json({ ok: false, error: "Usuario no encontrado." }, { status: 404 });
    const until = await lockedUntilFor(user.email);
    return NextResponse.json({
      ok: true,
      locked: Boolean(until),
      lockedUntil: until?.toISOString() ?? null,
    });
  } catch (error) {
    return apiError(error, "No se pudo leer la seguridad de la cuenta.");
  }
}

const bodySchema = z.object({ action: z.enum(["unlock"]) }).strict();

export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Acción inválida." }, { status: 400 });

    const user = await findMember(params.id, session.clinicId);
    if (!user) return NextResponse.json({ ok: false, error: "Usuario no encontrado." }, { status: 404 });

    const until = await lockedUntilFor(user.email);
    await resetLoginCounter({ email: user.email, userId: user.id, kind: "unlock" });
    const name = `${user.profile?.firstName ?? ""} ${user.profile?.lastName ?? ""}`.trim() || user.email;
    await AuditService.record(
      {
        clinicId: session.clinicId,
        actorId: session.userId,
        module: "usuarios",
        action: "account_unlocked",
        entityType: "User",
        entityId: user.id,
        security: true,
        summary: until
          ? `Desbloqueó el ingreso de ${name} (estaba bloqueado hasta las ${formatChile(until, "time")})`
          : `Reinició el contador de intentos de ingreso de ${name}`,
      },
      req,
    );
    return NextResponse.json({ ok: true, locked: false });
  } catch (error) {
    return apiError(error, "No se pudo desbloquear la cuenta.");
  }
}
