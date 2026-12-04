import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { canPerform } from "@/lib/permissions";
import { ResourceService } from "@/server/resources/ResourceService";
import { resourceFail } from "@/server/resources/http";

export const dynamic = "force-dynamic";

/** PA11 · GET /api/resources → boxes, salas y equipos activos de la sede. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "BOXES");
    const items = await ResourceService.list(session.clinicId);
    return NextResponse.json({ ok: true, items, canEdit: canPerform(session, "BOXES", "edit") });
  } catch (error) {
    return resourceFail(error, "No se pudieron cargar los recursos.");
  }
}

const createSchema = z.object({ name: z.string().trim().min(1).max(80), kind: z.enum(["ROOM", "EQUIPMENT"]), notes: z.string().max(300).nullish() });

/** PA11 · POST /api/resources {name, kind, notes} → nueva sala o equipo. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "BOXES", "create");
    requireRole(session, ["ADMIN"], "BOXES");
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const item = await ResourceService.create(session.clinicId, parsed.data, session.userId);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return resourceFail(error, "No se pudo crear el recurso.");
  }
}
