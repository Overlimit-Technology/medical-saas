import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { PromotionsService } from "@/server/promotions/PromotionsService";
import { eventErrorResponse } from "@/server/events/http";
import { promotionInputSchema } from "@/server/promotions/schema";

export const dynamic = "force-dynamic";

const patchSchema = z.union([
  z.object({ action: z.enum(["archive", "unarchive"]) }),
  promotionInputSchema.extend({ action: z.literal("update") }),
]);

/** PATCH /api/promotions/:id -> { action: "update", ...campos } | { action: "archive" | "unarchive" }. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = patchSchema.parse(await req.json());
    const item =
      body.action === "update"
        ? await PromotionsService.update(session, params.id, body)
        : await PromotionsService.setArchived(session, params.id, body.action === "archive");
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo guardar la promoción.");
  }
}
