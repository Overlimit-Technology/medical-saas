import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { prisma } from "@/lib/prisma";
import { parseAutoReplyConfig } from "@/server/chat-meta/autoReplyDispatch";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Usa formato HH:MM.");
const configSchema = z.object({
  keywords: z.array(z.object({ keyword: z.string().trim().min(1).max(60), reply: z.string().trim().min(1).max(1000) })).max(50),
  afterHours: z.object({ enabled: z.boolean(), from: hhmm, to: hhmm, reply: z.string().trim().max(1000) }),
});

/** GET/PUT /api/crm/auto-replies -> configuración de respuestas automáticas de la sede (solo administración). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "CHAT");
    const settings = await prisma.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { autoReplies: true } });
    return NextResponse.json({ ok: true, config: parseAutoReplyConfig(settings?.autoReplies) });
  } catch (error) {
    return apiError(error, "No se pudo cargar la configuración.");
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "CHAT");
    const parsed = configSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    await prisma.clinicSettings.upsert({
      where: { clinicId: session.clinicId },
      create: { clinicId: session.clinicId, autoReplies: parsed.data },
      update: { autoReplies: parsed.data },
    });
    return NextResponse.json({ ok: true, config: parsed.data });
  } catch (error) {
    return apiError(error, "No se pudo guardar la configuración.");
  }
}
