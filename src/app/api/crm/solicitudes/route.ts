import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { TaskRequestService } from "@/server/crm/TaskRequestService";

/** GET /api/crm/solicitudes?status=PENDING -> solicitudes de tareas de la sede. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "TAREAS");
    const raw = new URL(req.url).searchParams.get("status");
    const status = raw === "APPROVED" || raw === "REJECTED" ? raw : "PENDING";
    const items = await TaskRequestService.list({ userId: session.userId, clinicId: session.clinicId }, status);
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return apiError(error, "No se pudieron cargar las solicitudes.");
  }
}
