import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { CampaignsService } from "@/server/campaigns/CampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().trim().min(1, "Escribe el nombre de la campaña.").max(100),
  goal: z.string().trim().max(120).optional().default(""),
  startsOn: z.string().max(10).nullable().optional(),
  endsOn: z.string().max(10).nullable().optional(),
  budget: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  eventIds: z.array(z.string().max(60)).max(200).optional(),
  promotionIds: z.array(z.string().max(60)).max(200).optional(),
});

/** GET /api/campaigns -> campañas de la sede con sus cifras. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, items: await CampaignsService.list(session) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar las campañas.");
  }
}

/** POST /api/campaigns -> crea una campaña (solo administración). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    // El permiso se revisa antes de crear (el servicio además exige administración).
    requireRole(session, ["ADMIN"], "LEADS");
    const item = await CampaignsService.create(session, createSchema.parse(await req.json()));
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo crear la campaña.");
  }
}
