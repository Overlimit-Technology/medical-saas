import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";
import { importSchema } from "../../schemas";

export const maxDuration = 60;

/** POST /api/crm/contacts/import -> crea interesados desde un CSV (hasta 1.000 filas; salta los repetidos). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = importSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } });
    const res = await ContactsService.importLeads(session, parsed.data.rows, user?.name ?? null);
    return NextResponse.json({ ok: true, ...res });
  } catch (error) {
    return apiError(error, "No se pudo importar el archivo.");
  }
}
