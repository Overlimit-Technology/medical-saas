import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { prisma } from "@/lib/prisma";
import { MAX_CAMPAIGNS, MAX_KEYWORDS, META_PRIVATE_REPLY_HOURLY_CAP, parseCommentRepliesConfig } from "@/lib/chat/commentReplies";

const campaignSchema = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1, "Ponle nombre a cada campaña.").max(80),
  enabled: z.boolean(),
  mediaIds: z.array(z.string().regex(/^\d{1,32}$/)).max(50),
  keywords: z.array(z.string().trim().min(1).max(60)).min(1, "Cada campaña necesita al menos una palabra clave.").max(MAX_KEYWORDS),
  wholeWord: z.boolean(),
  dmText: z.string().trim().min(1, "Cada campaña necesita el mensaje privado.").max(1000),
  publicReplies: z.array(z.string().trim().min(1).max(300)).max(5),
});

const configSchema = z.object({
  enabled: z.boolean(),
  hourlyLimit: z.number().int().min(1).max(META_PRIVATE_REPLY_HOURLY_CAP),
  campaigns: z.array(campaignSchema).max(MAX_CAMPAIGNS),
});

/** GET/PUT /api/crm/instagram-comments -> campañas de respuesta a comentarios, actividad y estado de la conexión. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "CHAT");
    const clinicId = session.clinicId;
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [settings, connection, recent, byCampaign, last24] = await Promise.all([
      prisma.clinicSettings.findUnique({ where: { clinicId }, select: { instagramCommentReplies: true } }),
      prisma.metaConnection.findFirst({
        where: { clinicId, channel: "INSTAGRAM", status: "CONNECTED" },
        select: { instagramUsername: true },
      }),
      prisma.instagramCommentReply.findMany({
        where: { clinicId },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { id: true, campaignId: true, commenterUsername: true, matchedKeyword: true, status: true, dmSent: true, publicSent: true, error: true, createdAt: true },
      }),
      prisma.instagramCommentReply.groupBy({ by: ["campaignId"], where: { clinicId, dmSent: true }, _count: { _all: true } }),
      prisma.instagramCommentReply.groupBy({ by: ["status"], where: { clinicId, createdAt: { gte: since } }, _count: { _all: true } }),
    ]);

    return NextResponse.json({
      ok: true,
      config: parseCommentRepliesConfig(settings?.instagramCommentReplies),
      instagram: connection ? { connected: true, username: connection.instagramUsername } : { connected: false, username: null },
      recent,
      sentByCampaign: Object.fromEntries(byCampaign.map((r) => [r.campaignId, r._count._all])),
      last24h: Object.fromEntries(last24.map((r) => [r.status, r._count._all])),
    });
  } catch (error) {
    return apiError(error, "No se pudo cargar la configuración.");
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "CHAT");
    const parsed = configSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    }
    const ids = parsed.data.campaigns.map((c) => c.id);
    if (new Set(ids).size !== ids.length) {
      return NextResponse.json({ ok: false, error: "Hay campañas repetidas." }, { status: 400 });
    }
    await prisma.clinicSettings.upsert({
      where: { clinicId: session.clinicId },
      create: { clinicId: session.clinicId, instagramCommentReplies: parsed.data },
      update: { instagramCommentReplies: parsed.data },
    });
    return NextResponse.json({ ok: true, config: parsed.data });
  } catch (error) {
    return apiError(error, "No se pudo guardar la configuración.");
  }
}
