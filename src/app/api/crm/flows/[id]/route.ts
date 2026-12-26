import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { FlowsService } from "@/server/crm/flows/FlowsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

const statusSchema = z.object({ action: z.literal("status"), status: z.enum(["draft", "active", "paused"]) });

/** GET -> el flujo con su lienzo. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: await FlowsService.get(session, params.id) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo cargar el flujo.");
  }
}

/** PATCH -> { action: "status", status } cambia el estado; cualquier otro cuerpo guarda el flujo. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const body = await req.json();
    const status = statusSchema.safeParse(body);
    if (status.success) {
      await FlowsService.setStatus(session, params.id, status.data.status);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ ok: true, item: await FlowsService.save(session, params.id, body) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo guardar el flujo.");
  }
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    await FlowsService.remove(session, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo eliminar el flujo.");
  }
}
