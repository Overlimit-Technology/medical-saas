import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { LandingPagesService } from "@/server/landing/LandingPagesService";
import { landingFail } from "@/server/landing/http";
import { canCreateEvents } from "@/server/events/EventsService";

export const dynamic = "force-dynamic";

/** F-048 · GET /api/landings → páginas de la sede con visitas y clics. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, items: await LandingPagesService.list(session), can: { create: canCreateEvents(session) } });
  } catch (error) {
    return landingFail(error, "No se pudieron cargar las páginas.");
  }
}

const createSchema = z.object({ title: z.string().trim().min(1, "Ponle un nombre a la página.").max(120) });

/** F-048 · POST /api/landings {title} → crea una página con una plantilla inicial (sin publicar). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const item = await LandingPagesService.create(session, createSchema.parse(await req.json().catch(() => null)));
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return landingFail(error, "No se pudo crear la página.");
  }
}
