import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePortalApi } from "@/server/portal/PortalService";
import { invalid, portalErrorResponse } from "@/server/portal/apiResponse";
import { noticePreferences, updateNoticePreferences } from "@/server/consent/ConsentService";
import { clientIp } from "@/server/booking/publicRateLimit";

export const dynamic = "force-dynamic";

/** 2.6 · «Mis avisos»: el paciente ve y cambia por separado WhatsApp, correo, encuestas y publicidad. */
export async function GET(_req: Request, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  try {
    const ctx = await requirePortalApi(params.slug);
    return NextResponse.json({ ok: true, preferences: await noticePreferences(ctx.clinic.clinicId, ctx.patient.id) });
  } catch (error) {
    return portalErrorResponse(error, "No pudimos cargar tus avisos.");
  }
}

const bodySchema = z.object({ whatsapp: z.boolean().optional(), email: z.boolean().optional(), surveys: z.boolean().optional(), marketing: z.boolean().optional() });

export async function PATCH(req: Request, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  try {
    const ctx = await requirePortalApi(params.slug);
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return invalid(parsed.error.issues[0]?.message);
    const preferences = await updateNoticePreferences({ clinicId: ctx.clinic.clinicId, patientId: ctx.patient.id, prefs: parsed.data, ip: clientIp(req) });
    return NextResponse.json({ ok: true, preferences });
  } catch (error) {
    return portalErrorResponse(error, "No pudimos guardar tus avisos.");
  }
}
