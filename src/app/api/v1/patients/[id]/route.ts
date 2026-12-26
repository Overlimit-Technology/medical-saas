import { prisma } from "@/lib/prisma";
import { ApiAuthError } from "@/server/api/ApiKeyService";
import { apiV1 } from "@/server/api/v1";
import { toApiPatient, PATIENT_SELECT } from "@/server/api/serializers";

export const dynamic = "force-dynamic";

/** GET /api/v1/patients/{id} → un paciente de la sede. */
export async function GET(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return apiV1("patients:read", "GET /api/v1/patients/{id}", async (ctx) => {
    const row = await prisma.patient.findFirst({ where: { id: params.id, clinicId: ctx.clinicId }, select: PATIENT_SELECT });
    if (!row) throw new ApiAuthError(404, "not_found", "Paciente no encontrado.");
    return { body: { data: toApiPatient(row) }, count: 1 };
  })(req);
}
