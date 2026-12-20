import { requireClinicSession } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { canUseCaja } from "@/lib/navigation";
import { apiError } from "@/server/http/apiError";
import { legacyCashGone } from "@/server/caja/legacyCash";

/** POST /api/caja/cierre (cierre de la caja diaria antigua) -> 410. Desde 1.4 se cierra el turno en /caja. */
export async function POST() {
  try {
    const session = await requireClinicSession();
    requireAction(session, "CAJA", "create");
    if (!canUseCaja(session)) throw new Error("Acceso denegado.");
    return legacyCashGone();
  } catch (error) {
    return apiError(error, "No se pudo cerrar la caja.");
  }
}
