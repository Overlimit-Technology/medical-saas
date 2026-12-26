import { NextResponse } from "next/server";
import { z } from "zod";
import { PortalError, PortalLinkService } from "@/server/portal/PortalLinkService";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { reportError } from "@/server/monitoring/errorMonitor";

const schema = z.object({ communications: z.boolean() });

/** PUT /api/portal/[token]/preferencias {communications} -> el paciente acepta o retira su consentimiento. */
export async function PUT(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  if (await isPublicRateLimited(req, "book")) return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, { status: 429 });
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
  try {
    await PortalLinkService.setConsent(params.token, parsed.data.communications);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PortalError) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    await reportError(error, { source: "api", route: "/api/enlace/[token]/preferencias", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudo guardar." }, { status: 500 });
  }
}
