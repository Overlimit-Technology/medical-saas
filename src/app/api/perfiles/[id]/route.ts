import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireClinicSession } from "@/server/auth/requireSession";
import { PerfilesService } from "@/server/perfiles/PerfilesService";
import { apiError } from "@/server/http/apiError";
import { profileSchema } from "../schemas";

const notFound = (e: unknown) => e instanceof Error && e.message === "No encontramos ese cargo.";

/** PATCH /api/perfiles/[id] -> edita el perfil y actualiza a quienes lo tienen. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const parsed = profileSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    const item = await PerfilesService.update(session, params.id, { ...parsed.data, answers: (parsed.data.answers ?? null) as Prisma.InputJsonValue | null });
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    if (notFound(error)) return NextResponse.json({ ok: false, error: "No encontramos ese cargo." }, { status: 404 });
    return apiError(error, "No se pudo guardar el perfil.");
  }
}

/** DELETE /api/perfiles/[id] -> borra el perfil; las personas conservan sus permisos. */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    await PerfilesService.remove(session, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (notFound(error)) return NextResponse.json({ ok: false, error: "No encontramos ese cargo." }, { status: 404 });
    return apiError(error, "No se pudo borrar el perfil.");
  }
}
