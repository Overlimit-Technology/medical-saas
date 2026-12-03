import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { apiError } from "@/server/http/apiError";
import { LeadsService } from "@/server/leads/LeadsService";

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "LEADS", "create");
    requireRole(session, ["ADMIN"], "LEADS");
    const body = await req.json();
    if (!body.name?.trim()) {
      return NextResponse.json({ ok: false, error: "El nombre es obligatorio." }, { status: 400 });
    }

    // Resolve user name for activity log
    const { prisma } = await import("@/lib/prisma");
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { name: true },
    });

    const lead = await LeadsService.createLead(session.clinicId, body, user?.name ?? undefined);
    return NextResponse.json({ ok: true, item: lead });
  } catch (e: unknown) {
    return apiError(e, "Error al crear lead.");
  }
}
