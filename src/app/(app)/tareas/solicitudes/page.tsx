import { redirect } from "next/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import { hasPermission } from "@/lib/permissions";
import { TaskRequestService } from "@/server/crm/TaskRequestService";
import Solicitudes from "@/presentation/tareas/Solicitudes";
import { configuredAppOrigin } from "@/server/http/trustedOrigin";

export const dynamic = "force-dynamic";

/** Solicitudes de tareas que llegan por el enlace público de la sede; la administración aprueba o rechaza. */
export default async function SolicitudesPage() {
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  if (!hasPermission(session.role, session.permissions, "TAREAS", session.isSuperAdmin)) redirect("/sin-acceso");
  const scope = { userId: session.userId, clinicId: session.clinicId };
  const [key, pending, approved, rejected] = await Promise.all([
    TaskRequestService.ensureKey(session.clinicId),
    TaskRequestService.list(scope, "PENDING"),
    TaskRequestService.list(scope, "APPROVED", 10),
    TaskRequestService.list(scope, "REJECTED", 10),
  ]);
  const origin = configuredAppOrigin() ?? "";
  return <Solicitudes publicPath={`/solicitud/${key}`} origin={origin} pending={pending.map(toRow)} approved={approved.map(toRow)} rejected={rejected.map(toRow)} />;
}

type Row = Awaited<ReturnType<typeof TaskRequestService.list>>[number];
function toRow(r: Row) {
  return { id: r.id, title: r.title, details: r.details, requesterName: r.requesterName, requesterContact: r.requesterContact, status: r.status, createdAt: r.createdAt.toISOString(), taskId: r.taskId };
}
