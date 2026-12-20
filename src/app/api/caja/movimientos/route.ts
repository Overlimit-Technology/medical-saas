import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { legacyCashGone } from "@/server/caja/legacyCash";

/**
 * POST /api/caja/movimientos (caja diaria antigua) -> 410. Desde 1.4 los ingresos y egresos se registran en la
 * caja por turno (/api/caja/egresos). Se mantiene el chequeo de permisos para no revelar nada a quien no tiene acceso.
 */
export async function POST() {
  try {
    const session = await requireClinicSession();
    requireAction(session, "CAJA", "create");
    requireRole(session, ["ADMIN"], "CAJA");
    return legacyCashGone();
  } catch (error) {
    return apiError(error, "No se pudo registrar el movimiento.");
  }
}
