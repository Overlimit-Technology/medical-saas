import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";
import { consentSchema } from "../../schemas";

/** POST /api/crm/contacts/consent -> registra si acepta comunicaciones (queda la fecha y el AuditLog). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = consentSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    const res = await ContactsService.setConsent(session, parsed.data.key, parsed.data.consent);
    return NextResponse.json({ ok: true, ...res });
  } catch (error) {
    return apiError(error, "No se pudo guardar el consentimiento.");
  }
}
