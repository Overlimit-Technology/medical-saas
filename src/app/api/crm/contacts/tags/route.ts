import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";
import { tagsSchema } from "../../schemas";

/** POST /api/crm/contacts/tags -> agrega o quita etiquetas a varios contactos a la vez. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = tagsSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    const res = await ContactsService.updateTags(session, parsed.data.keys, parsed.data.add, parsed.data.remove);
    return NextResponse.json({ ok: true, ...res });
  } catch (error) {
    return apiError(error, "No se pudieron cambiar las etiquetas.");
  }
}
