import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { CampaignsService } from "@/server/campaigns/CampaignsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET /api/campaigns/:id -> campaña con sus cifras por evento, promoción y canal. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: await CampaignsService.get(session, params.id) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo cargar la campaña.");
  }
}

const updateSchema = z.object({
  action: z.literal("update"),
  name: z.string().trim().min(1, "Escribe el nombre de la campaña.").max(100),
  goal: z.string().trim().max(120).optional().default(""),
  startsOn: z.string().max(10).nullable().optional(),
  endsOn: z.string().max(10).nullable().optional(),
  budget: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  eventIds: z.array(z.string().max(60)).max(200).optional(),
  promotionIds: z.array(z.string().max(60)).max(200).optional(),
});
const patchSchema = z.union([z.object({ action: z.enum(["archive", "unarchive"]) }), updateSchema]);

/** PATCH /api/campaigns/:id -> { action: "update", ...campos } | { action: "archive" | "unarchive" }. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const body = patchSchema.parse(await req.json());
    const item =
      body.action === "update"
        ? await CampaignsService.update(session, params.id, body)
        : await CampaignsService.setArchived(session, params.id, body.action === "archive");
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo guardar la campaña.");
  }
}
