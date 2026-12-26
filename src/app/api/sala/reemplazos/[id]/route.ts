import { z } from "zod";
import { hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import { SalaAccess, SalaError, canAuthorize } from "@/server/sala/SalaAccess";
import { ok, salaFail } from "@/server/sala/salaHttp";

export const dynamic = "force-dynamic";

const body = z.object({ approve: z.boolean(), pin: z.string().max(12), approverId: z.string().min(1).max(64).optional() });

async function visible(id: string) {
  const session = await requireClinicSession();
  const item = await SalaAccess.read(session.clinicId, id);
  const own = session.userId === item.assignedDoctorId || canAuthorize(session);
  const inRoom = hasPermission(session.role, session.permissions, "AGENDA", session.isSuperAdmin);
  if (!own && !inRoom) throw new SalaError("Pedido no encontrado.", 404);
  return { session, item, own, inRoom };
}

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const { item, own } = await visible(params.id);
    return ok({ ...item, canDecide: own });
  } catch (error) {
    return salaFail(error, "No se pudo leer el pedido.");
  }
}

/** Decide con PIN: el propio desde su cuenta, o el de quien esté presente en la sala. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new SalaError("Datos inválidos.");
    const { session, inRoom } = await visible(params.id);
    const approverId = parsed.data.approverId ?? session.userId;
    if (approverId !== session.userId && !inRoom) throw new SalaError("Acceso denegado.", 403);
    return ok(await SalaAccess.decide({ clinicId: session.clinicId, id: params.id, approverId, pin: parsed.data.pin, approve: parsed.data.approve }, req));
  } catch (error) {
    return salaFail(error, "No se pudo guardar la decisión.");
  }
}
