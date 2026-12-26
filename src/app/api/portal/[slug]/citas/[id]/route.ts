import { NextResponse } from "next/server";
import { z } from "zod";
import { PortalService, requirePortalApi } from "@/server/portal/PortalService";
import { invalid, portalErrorResponse, tooMany } from "@/server/portal/apiResponse";
import { clientIp, isPublicRateLimited } from "@/server/booking/publicRateLimit";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm") }),
  z.object({ action: z.literal("cancel") }),
  // F-015: cambiar a otra hora libre desde el portal.
  z.object({ action: z.literal("reschedule"), newStartAt: z.string().datetime(), doctorId: z.string().min(1).max(64).nullish() }),
]);

export async function PATCH(req: Request, props: { params: Promise<{ slug: string; id: string }> }) {
  const params = await props.params;
  try {
    const ctx = await requirePortalApi(params.slug);
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return invalid("Acción inválida.");
    const input = parsed.data;
    if (input.action === "reschedule" && (await isPublicRateLimited(req, "selfService"))) return tooMany();
    const result = await PortalService.changeAppointment(
      ctx,
      params.id,
      input.action,
      input.action === "reschedule" ? { newStartAt: input.newStartAt, doctorId: input.doctorId ?? null } : {},
      { ip: clientIp(req), userAgent: req.headers.get("user-agent"), origin: new URL(req.url).origin }
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return portalErrorResponse(error, "No pudimos actualizar tu cita.");
  }
}
