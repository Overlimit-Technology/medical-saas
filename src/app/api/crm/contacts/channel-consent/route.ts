import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";
import { channelConsentSchema } from "../../schemas";

/** POST /api/crm/contacts/channel-consent -> marca o desmarca un canal (correo, WhatsApp, SMS, llamadas) de un interesado. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = channelConsentSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    const res = await ContactsService.setChannelConsent(session, parsed.data.key, parsed.data.channel, parsed.data.granted);
    return NextResponse.json({ ok: true, ...res });
  } catch (error) {
    return apiError(error, "No se pudo guardar el consentimiento por canal.");
  }
}
