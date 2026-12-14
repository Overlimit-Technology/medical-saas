import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isPublicRateLimited } from "@/server/booking/publicRateLimit";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  // F-048: "landing" = página armada con el editor (/l/<slug>).
  type: z.enum(["event", "promotion", "landing"]),
  slug: z.string().min(3).max(80),
  kind: z.enum(["view", "cta"]),
  ref: z.string().max(40).nullable().optional(),
  visitor: z.string().min(8).max(80),
});

/**
 * POST /api/public/track -> una visita (o un clic en el botón) en la página pública de un evento o
 * promoción, para medir campañas. Lo manda el navegador (los que solo leen el link para la vista
 * previa, como WhatsApp, no cuentan). No guarda datos personales: el id del navegador va cifrado.
 */
export async function POST(req: Request) {
  if (await isPublicRateLimited(req, "read")) return new NextResponse(null, { status: 204 });
  try {
    const raw = await req.text();
    const body = bodySchema.parse(JSON.parse(raw));
    const item =
      body.type === "event"
        ? await prisma.clinicEvent.findUnique({ where: { slug: body.slug }, select: { id: true, clinicId: true } })
        : body.type === "landing"
          ? await prisma.clinicLandingPage.findFirst({ where: { slug: body.slug, published: true, archived: false }, select: { id: true, clinicId: true } })
          : await prisma.clinicPromotion.findUnique({ where: { slug: body.slug }, select: { id: true, clinicId: true } });
    if (!item) return new NextResponse(null, { status: 204 });

    const visitorKey = createHash("sha256").update(`${body.visitor}:${item.id}`).digest("hex").slice(0, 32);
    const target = body.type === "event" ? { eventId: item.id } : body.type === "landing" ? { landingId: item.id } : { promotionId: item.id };
    const source = body.ref?.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 30) || null;

    // Recargar la página no suma otra visita: una por persona cada 30 minutos.
    if (body.kind === "view") {
      const recent = await prisma.clinicPageView.findFirst({
        where: { ...target, kind: "view", visitorKey, createdAt: { gte: new Date(Date.now() - 30 * 60_000) } },
        select: { id: true },
      });
      if (recent) return new NextResponse(null, { status: 204 });
    }

    await prisma.clinicPageView.create({ data: { clinicId: item.clinicId, ...target, kind: body.kind, source, visitorKey } });
    return new NextResponse(null, { status: 204 });
  } catch {
    return new NextResponse(null, { status: 204 });
  }
}
