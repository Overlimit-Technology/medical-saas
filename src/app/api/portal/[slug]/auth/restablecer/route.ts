import { NextResponse } from "next/server";
import { z } from "zod";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";
import { PortalAuthService } from "@/server/portal/PortalAuthService";
import { setPortalSession } from "@/server/portal/portalSession";
import { invalid, portalErrorResponse, requirePortalClinic, tooMany } from "@/server/portal/apiResponse";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  identifier: z.string().trim().min(3).max(120),
  code: z.string().trim().regex(/^\d{6}$/, "El código tiene 6 números."),
  password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres.").max(120),
});

/** Paso 2 de recuperar la contrasena: valida el codigo, guarda la nueva e inicia la sesion. */
export async function POST(req: Request, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  try {
    if (await isPublicRateLimited(req, "portalAuth")) return tooMany();
    const clinic = await requirePortalClinic(params.slug);
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return invalid(parsed.error.issues[0]?.message);
    const account = await PortalAuthService.resetPassword(clinic, parsed.data);
    await setPortalSession({ accountId: account.id, patientId: account.patientId, clinicId: account.clinicId });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return portalErrorResponse(error, "No pudimos cambiar tu contraseña.");
  }
}
