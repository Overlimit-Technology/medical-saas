import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { ResourceService } from "@/server/resources/ResourceService";
import { resourceFail } from "@/server/resources/http";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  status: z.enum(["ACTIVE", "MAINTENANCE"]).optional(),
  notes: z.string().max(300).nullish(),
  // F-029: ficha del equipo.
  brand: z.string().trim().max(80).nullish(),
  model: z.string().trim().max(80).nullish(),
  serialNumber: z.string().trim().max(80).nullish(),
  maintenanceEveryDays: z.number().int().min(1).max(1825).nullable().optional(),
  // F-011: unidades iguales del recurso.
  units: z.number().int().min(1).max(50).optional(),
});

/** PA11 · PATCH /api/resources/[id] {name?, status?, notes?} → editar o poner en mantención. */
export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "BOXES", "edit");
    requireRole(session, ["ADMIN"], "BOXES");
    const parsed = patchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const item = await ResourceService.update(session.clinicId, params.id, parsed.data, session.userId);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return resourceFail(error, "No se pudo guardar el recurso.");
  }
}

/** PA11 · DELETE /api/resources/[id] → quitar una sala o equipo (sin citas futuras). */
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "BOXES", "delete");
    requireRole(session, ["ADMIN"], "BOXES");
    await ResourceService.remove(session.clinicId, params.id, session.userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return resourceFail(error, "No se pudo quitar el recurso.");
  }
}
