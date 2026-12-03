import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { apiError } from "@/server/http/apiError";
import { LeadsService } from "@/server/leads/LeadsService";

/** Probabilidad de cierre: número 0-100, null para estimarla por la posición; ausente = no cambia. */
const probabilityOf = (v: unknown) => (v === null ? null : typeof v === "number" && Number.isFinite(v) ? v : undefined);

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "create");
    requireRole(session, ["ADMIN"], "LEADS");
    const body = await req.json();
    if (!body.name?.trim()) {
      return NextResponse.json({ ok: false, error: "El nombre es obligatorio." }, { status: 400 });
    }
    const col = await LeadsService.createColumn(session.clinicId, {
      name: String(body.name).trim().slice(0, 60),
      color: body.color || "#818cf8",
      probability: probabilityOf(body.probability),
      pipelineId: typeof body.pipelineId === "string" ? body.pipelineId : null,
    });
    return NextResponse.json({ ok: true, item: LeadsService.mapColumn(col) });
  } catch (e: unknown) {
    return apiError(e, "Error al crear columna.");
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "edit");
    requireRole(session, ["ADMIN"], "LEADS");
    const body = await req.json();
    if (!body.id || !body.name?.trim()) {
      return NextResponse.json({ ok: false, error: "ID y nombre son obligatorios." }, { status: 400 });
    }
    await LeadsService.updateColumn(session.clinicId, body.id, {
      name: String(body.name).trim().slice(0, 60),
      color: body.color || "#818cf8",
      probability: probabilityOf(body.probability),
    });
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return apiError(e, "Error al actualizar columna.");
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "delete");
    requireRole(session, ["ADMIN"], "LEADS");
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ ok: false, error: "ID es obligatorio." }, { status: 400 });
    }
    await LeadsService.deleteColumn(session.clinicId, id);
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return apiError(e, "Error al eliminar columna.");
  }
}
