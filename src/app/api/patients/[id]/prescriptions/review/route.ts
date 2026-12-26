import { NextResponse } from "next/server";
import { z } from "zod";
import { PrescriptionsService } from "@/server/prescriptions/PrescriptionsService";
import { rxFail, rxSession } from "@/server/prescriptions/http";

export const dynamic = "force-dynamic";

const schema = z.object({ names: z.array(z.string().max(120)).max(20), allergies: z.string().max(1000).nullish() });

/** POST: revisa alergias y tipo de receta mientras se arma. No guarda nada. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await rxSession({ patientId: params.id });
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Revisa la receta." }, { status: 400 });
    return NextResponse.json({ ok: true, review: await PrescriptionsService.review(session, params.id, body.data) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return rxFail(error, "No pudimos revisar alergias.");
  }
}
