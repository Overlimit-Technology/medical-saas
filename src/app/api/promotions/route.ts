import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { PromotionsService } from "@/server/promotions/PromotionsService";
import { promotionInputSchema } from "@/server/promotions/schema";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET /api/promotions -> promociones de la sede. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, items: await PromotionsService.list(session) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar las promociones.");
  }
}

/** POST /api/promotions -> crea una promoción. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const item = await PromotionsService.create(session, promotionInputSchema.parse(await req.json()));
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo crear la promoción.");
  }
}
