import { NextResponse } from "next/server";
import { PortalService, requirePortalApi } from "@/server/portal/PortalService";
import { invalid, portalErrorResponse, tooMany } from "@/server/portal/apiResponse";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";

export const dynamic = "force-dynamic";

/** F-015 · GET /api/portal/[slug]/citas/[id]/horas?from=YYYY-MM-DD&doctorId= → horas libres para mover la cita. */
export async function GET(req: Request, props: { params: Promise<{ slug: string; id: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "read")) return tooMany();
    const ctx = await requirePortalApi(params.slug);
    const url = new URL(req.url);
    const from = url.searchParams.get("from") ?? undefined;
    if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) return invalid("Fecha inválida.");
    const data = await PortalService.rescheduleSlots(ctx, params.id, { fromDate: from, doctorId: url.searchParams.get("doctorId") });
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return portalErrorResponse(error, "No se pudieron cargar las horas.");
  }
}
