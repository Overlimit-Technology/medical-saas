import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { ResourceService } from "@/server/resources/ResourceService";
import { resourceFail } from "@/server/resources/http";

export const dynamic = "force-dynamic";

/** PA11 · GET /api/resources/treatments → qué salas y equipos pide cada tratamiento. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "BOXES");
    const items = await ResourceService.treatmentRequirements(session.clinicId);
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return resourceFail(error, "No se pudieron cargar los tratamientos.");
  }
}

const putSchema = z.object({ treatmentId: z.string().min(1).max(64), requirements: z.array(z.array(z.string().min(1).max(64)).max(10)).max(10) });

/** PA11 · PUT /api/resources/treatments {treatmentId, requirements: [[salaA, salaB], [equipo]]} → cada fila pide uno de sus recursos. */
export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "BOXES", "edit");
    requireRole(session, ["ADMIN"], "BOXES");
    const parsed = putSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    await ResourceService.setTreatmentRequirements(session.clinicId, parsed.data.treatmentId, parsed.data.requirements, session.userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return resourceFail(error, "No se pudieron guardar los recursos del tratamiento.");
  }
}
