import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { BoxesService } from "@/server/boxes/BoxesService";

const boxSchema = z.object({
  name: z.string().trim().min(1).max(60),
});

export async function GET() {
  try {
    const session = await requireClinicSession();
    const items = await BoxesService.list(session.clinicId);
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los boxes.");
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "BOXES", "create");
    requireRole(session, ["ADMIN"], "BOXES");

    const body = await req.json();
    const parsed = boxSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Escribe el nombre del box." }, { status: 400 });
    }

    const item = await BoxesService.create(session.clinicId, parsed.data.name);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return apiError(error, "No se pudo agregar el box.");
  }
}
