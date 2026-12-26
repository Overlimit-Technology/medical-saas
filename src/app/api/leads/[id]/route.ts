import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { apiError } from "@/server/http/apiError";
import { LeadsService } from "@/server/leads/LeadsService";

async function getUserName(userId: string) {
  const { prisma } = await import("@/lib/prisma");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return user?.name ?? undefined;
}

export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "edit");
    requireRole(session, ["ADMIN"], "LEADS");
    const body = await req.json();
    const userName = await getUserName(session.userId);
    await LeadsService.updateLead(session.clinicId, params.id, body, userName);
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return apiError(e, "Error al actualizar lead.");
  }
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "delete");
    requireRole(session, ["ADMIN"], "LEADS");
    await LeadsService.deleteLead(session.clinicId, params.id);
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    return apiError(e, "Error al eliminar lead.");
  }
}
