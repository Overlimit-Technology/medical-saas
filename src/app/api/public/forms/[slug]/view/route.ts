import { NextResponse } from "next/server";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { CaptureService } from "@/server/crm/CaptureService";

export const dynamic = "force-dynamic";

/**
 * POST /api/public/forms/[slug]/view -> registra una vista única del formulario (1.1).
 * La envía el navegador al abrir el formulario, también embebido, con un identificador anónimo.
 * Siempre responde 204: una vista que no se pudo contar no debe molestar a quien completa el formulario.
 */
export async function POST(req: Request, props: { params: Promise<{ slug: string }> }) {
 const params = await props.params;
 if (await isPublicRateLimited(req, "formView")) return new NextResponse(null, { status: 204 });
 const body = (await req.json().catch(() => ({}))) as { visitorId?: unknown };
 await CaptureService.recordView(params.slug, body.visitorId).catch(() => false);
 return new NextResponse(null, { status: 204 });
}
