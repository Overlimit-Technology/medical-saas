import { NextResponse } from "next/server";
import { PortalError, PortalLinkService } from "@/server/portal/PortalLinkService";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

/** GET /api/portal/[token] -> resumen del paciente (citas, pagos, preferencias). Público con enlace personal. */
export async function GET(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  if (await isPublicRateLimited(req, "read")) return NextResponse.json({ ok: false, error: "Demasiadas solicitudes. Espera un minuto." }, { status: 429 });
  try {
    return NextResponse.json({ ok: true, data: await PortalLinkService.summary(params.token) });
  } catch (error) {
    if (error instanceof PortalError) return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    console.error("[portal]", error);
    await reportError(error, { source: "api", route: "/api/enlace/[token]", status: 500 });
    return NextResponse.json({ ok: false, error: "No pudimos abrir tu portal. Prueba más tarde." }, { status: 500 });
  }
}
