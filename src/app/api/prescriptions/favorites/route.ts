import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { PrescriptionError, PrescriptionService } from "@/server/prescriptions/PrescriptionService";

export const dynamic = "force-dynamic";

const fail = (error: unknown, fallback: string) =>
  error instanceof PrescriptionError ? NextResponse.json({ ok: false, error: error.message }, { status: error.status }) : apiError(error, fallback);

/** 4.1 · Recetas frecuentes del profesional (sin datos de pacientes). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, items: await PrescriptionService.favorites(session) });
  } catch (error) {
    return fail(error, "No se pudieron cargar las recetas frecuentes.");
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const parsed = z.object({ name: z.string().min(1).max(80), items: z.array(z.record(z.string(), z.unknown())).min(1).max(20) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa el nombre y los medicamentos." }, { status: 400 });
    return NextResponse.json({ ok: true, item: await PrescriptionService.saveFavorite(session, parsed.data) });
  } catch (error) {
    return fail(error, "No se pudo guardar la receta frecuente.");
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await requireClinicSession();
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return NextResponse.json({ ok: false, error: "Falta la receta." }, { status: 400 });
    await PrescriptionService.deleteFavorite(session, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error, "No se pudo quitar la receta frecuente.");
  }
}
