import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { CallOutcome } from "@/lib/crm/contacts";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";
import { callSchema } from "../../schemas";

/** POST /api/crm/contacts/call -> resultado de una llamada en cola (nota, tarea y, si aplica, etapa). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = callSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } });
    const res = await ContactsService.logCall(session, { ...parsed.data, outcome: parsed.data.outcome as CallOutcome }, user?.name ?? null);
    return NextResponse.json(res);
  } catch (error) {
    return apiError(error, "No se pudo registrar la llamada.");
  }
}
