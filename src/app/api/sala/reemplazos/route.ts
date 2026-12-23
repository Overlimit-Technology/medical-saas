import { z } from "zod";
import { SalaAccess, SalaError } from "@/server/sala/SalaAccess";
import { ok, salaFail, salaSession } from "@/server/sala/salaHttp";

export const dynamic = "force-dynamic";

const body = z.object({ appointmentId: z.string().min(1).max(64), professionalId: z.string().min(1).max(64), pin: z.string().max(12) });

/** Pide atender a un paciente de otra persona. */
export async function POST(req: Request) {
  try {
    const session = await salaSession();
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new SalaError("Datos inválidos.");
    return ok(await SalaAccess.request({ clinicId: session.clinicId, ...parsed.data }, req));
  } catch (error) {
    return salaFail(error, "No se pudo pedir el reemplazo.");
  }
}
