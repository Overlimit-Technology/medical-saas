import { NextResponse } from "next/server";
import { z } from "zod";
import { ConsentError, ConsentRequestService } from "@/server/consents/ConsentRequestService";
import { clientIp } from "@/server/consents/consentHttp";
import { requirePortalApi } from "@/server/portal/PortalService";
import { portalErrorResponse, tooMany } from "@/server/portal/apiResponse";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  signerName: z.string().trim().min(3).max(120),
  relation: z.enum(["SELF", "PARENT", "GUARDIAN", "OTHER"]),
  signature: z.string().max(420_000),
  accept: z.literal(true),
});

const consentError = (error: ConsentError) => NextResponse.json({ ok: false, error: error.message }, { status: error.status });

/** F-019 · GET: texto del consentimiento pendiente del propio paciente (la sesión del portal reemplaza la verificación). */
export async function GET(req: Request, props: { params: Promise<{ slug: string; id: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "read")) return tooMany();
    const ctx = await requirePortalApi(params.slug);
    return NextResponse.json({ ok: true, ...(await ConsentRequestService.portalOpen(ctx.clinic.clinicId, ctx.patient.id, params.id)) });
  } catch (error) {
    if (error instanceof ConsentError) return consentError(error);
    return portalErrorResponse(error, "No pudimos abrir el consentimiento.");
  }
}

/** F-019 · POST: firma el consentimiento desde el portal. */
export async function POST(req: Request, props: { params: Promise<{ slug: string; id: string }> }) {
  const params = await props.params;
  try {
    if (Number(req.headers.get("content-length") ?? 0) > 500_000) return NextResponse.json({ ok: false, error: "La firma es demasiado grande." }, { status: 413 });
    if (await isPublicRateLimited(req, "selfService")) return tooMany();
    const ctx = await requirePortalApi(params.slug);
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Completa tu nombre, quién firma, la firma y la aceptación." }, { status: 400 });
    const result = await ConsentRequestService.portalSign(ctx.clinic.clinicId, ctx.patient.id, params.id, { ...body.data, ip: clientIp(req), userAgent: req.headers.get("user-agent") });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof ConsentError) return consentError(error);
    return portalErrorResponse(error, "No se pudo guardar la firma. Inténtalo de nuevo.");
  }
}
