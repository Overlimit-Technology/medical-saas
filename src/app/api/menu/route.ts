import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { readMenu } from "@/lib/menu";
import { requireClinicSession } from "@/server/auth/requireSession";
import { mapErrorToHttpStatus } from "@/server/fhir/r4/response";

export const dynamic = "force-dynamic";

/**
 * Menú lateral de la persona en su sede (ClinicMembership.menuLayout). Solo cambia el suyo.
 * PUT lo guarda; DELETE vuelve al inicial de su cargo. Se lee junto con el perfil (/api/profile/me).
 */
async function save(value: Prisma.InputJsonValue | typeof Prisma.DbNull) {
  const session = await requireClinicSession();
  const { count } = await prisma.clinicMembership.updateMany({
    where: { userId: session.userId, clinicId: session.clinicId },
    data: { menuLayout: value },
  });
  if (!count) return NextResponse.json({ ok: false, error: "No perteneces a esta sede, así que el menú no se puede guardar." }, { status: 403 });
  return NextResponse.json({ ok: true });
}

function fail(error: unknown) {
  const message = error instanceof Error ? error.message : "No se pudo guardar tu menú.";
  const status = mapErrorToHttpStatus(message);
  if (status >= 500) console.error("Error al guardar el menú:", error);
  return NextResponse.json({ ok: false, error: status >= 500 ? "No se pudo guardar tu menú." : message }, { status });
}

export async function PUT(req: Request) {
  try {
    const layout = readMenu(await req.json().catch(() => null));
    if (!layout) return NextResponse.json({ ok: false, error: "El menú no es válido." }, { status: 400 });
    return await save(layout);
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE() {
  try {
    return await save(Prisma.DbNull);
  } catch (error) {
    return fail(error);
  }
}
