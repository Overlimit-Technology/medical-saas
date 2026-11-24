import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { generatePassword, hashPassword } from "@/lib/password";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";
import { recordSuperAdminAction } from "@/server/super-admin/gestion/audit";
import { gestionErrorResponse, readJson } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

const schema = z.object({}).strict();

// Genera una clave temporal para un usuario de la sede (se muestra una sola vez y debe cambiarla al entrar).
// Solo usuarios con membresia en esa sede y que no sean super admin. La clave nunca se registra.
export async function POST(req: Request, context: { params: { clinicId: string; userId: string } }) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const body = await readJson(req);
  if (!schema.safeParse(body ?? {}).success) return jsonError("Datos invalidos.", 400);
  try {
    const membership = await prisma.clinicMembership.findUnique({
      where: { userId_clinicId: { userId: context.params.userId, clinicId: context.params.clinicId } },
      select: {
        clinic: { select: { id: true, name: true } },
        user: { select: { id: true, email: true, isSuperAdmin: true } },
      },
    });
    if (!membership) return jsonError("El usuario no pertenece a este cliente.", 404);
    if (membership.user.isSuperAdmin) return jsonError("No se puede restablecer la clave de un super admin desde aqui.", 403);

    const temporaryPassword = generatePassword();
    const passwordHash = await hashPassword(temporaryPassword);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: membership.user.id }, data: { passwordHash, mustChangePassword: true } });
      await recordSuperAdminAction(tx, {
        actor: g.actor,
        clinicId: membership.clinic.id,
        action: "USER_RESET_PASSWORD",
        summary: `Se restableció la clave de ${membership.user.email}.`,
        after: { userId: membership.user.id, mustChangePassword: true },
      });
    });
    return NextResponse.json({ ok: true, temporaryPassword });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo restablecer la clave.", "reset-password POST");
  }
}
