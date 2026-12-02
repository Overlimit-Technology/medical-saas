import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";

export const dynamic = "force-dynamic";

const schema = z.object({ keep: z.string().max(80), remove: z.string().max(80) });

/** POST { keep, remove } -> fusiona dos contactos duplicados (D-181). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await ContactsService.merge(session, parsed.data.keep, parsed.data.remove, null)) });
  } catch (error) {
    return apiError(error, "No se pudieron fusionar los contactos.");
  }
}
