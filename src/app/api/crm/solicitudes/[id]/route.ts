import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { TaskRequestService } from "@/server/crm/TaskRequestService";

const bodySchema = z.object({ decision: z.enum(["approve", "reject"]) });

/** POST /api/crm/solicitudes/{id} -> aprueba (crea la tarea) o rechaza una solicitud. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "TAREAS");
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Elige aprobar o rechazar." }, { status: 400 });
    const res = await TaskRequestService.decide({ userId: session.userId, clinicId: session.clinicId }, params.id, parsed.data.decision === "approve");
    return NextResponse.json({ ok: true, ...res });
  } catch (error) {
    return apiError(error, "No se pudo resolver la solicitud.");
  }
}
