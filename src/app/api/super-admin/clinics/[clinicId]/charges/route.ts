import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";
import { getClinicCharges } from "@/server/super-admin/gestion/billingService";
import { gestionErrorResponse } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

// Pestana Pagos de la ficha: cobros de suscripcion y pagos registrados del cliente.
export async function GET(_req: Request, context: { params: { clinicId: string } }) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  try {
    const exists = await prisma.clinic.findUnique({ where: { id: context.params.clinicId }, select: { id: true } });
    if (!exists) return jsonError("Cliente no encontrado.", 404);
    return NextResponse.json({ ok: true, ...(await getClinicCharges(exists.id)) });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudieron cargar los cobros.", "clinics/[id]/charges GET");
  }
}
