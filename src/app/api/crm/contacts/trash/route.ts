import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";

export const dynamic = "force-dynamic";

const schema = z.object({ action: z.enum(["restore", "purge"]), keys: z.array(z.string().max(80)).min(1).max(500) });

/** GET -> interesados archivados (papelera, D-181). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, items: await ContactsService.trash(session) });
  } catch (error) {
    return apiError(error, "No se pudo cargar la papelera.");
  }
}

/** POST { action: "restore" | "purge", keys } -> restaura o borra para siempre. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const r = parsed.data.action === "restore" ? await ContactsService.restore(session, parsed.data.keys, null) : await ContactsService.purge(session, parsed.data.keys);
    return NextResponse.json({ ok: true, ...r });
  } catch (error) {
    return apiError(error, "No se pudo completar.");
  }
}
