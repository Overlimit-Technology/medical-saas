import { NextResponse } from "next/server";
import { PortalError, PortalLinkService } from "@/server/portal/PortalLinkService";
import { SelfServiceError } from "@/server/appointments/SelfService";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

/** PA15 · GET /api/enlace/[token]/citas/[id]/horas?from=YYYY-MM-DD&doctorId= → horas libres para mover la cita. */
export async function GET(req: Request, props: { params: Promise<{ token: string; id: string }> }) {
  const params = await props.params;
  if (await isPublicRateLimited(req, "read")) return NextResponse.json({ ok: false, error: "Demasiadas consultas. Espera un momento." }, { status: 429 });
  const url = new URL(req.url);
  const from = url.searchParams.get("from") ?? undefined;
  if (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) return NextResponse.json({ ok: false, error: "Fecha inválida." }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await PortalLinkService.slots(params.token, params.id, { fromDate: from, doctorId: url.searchParams.get("doctorId") })) });
  } catch (error) {
    if (error instanceof SelfServiceError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    if (error instanceof PortalError) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    console.error("[portal/horas]", error instanceof Error ? error.message : error);
    await reportError(error, { source: "api", route: "/api/enlace/[token]/citas/[id]/horas", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudieron cargar las horas." }, { status: 500 });
  }
}
