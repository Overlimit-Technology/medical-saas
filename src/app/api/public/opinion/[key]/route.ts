import { NextResponse } from "next/server";
import { z } from "zod";
import { ReviewGateService } from "@/server/crm/ReviewGateService";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ key: string }> };

const bodySchema = z.object({
  score: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional().default(""),
});

// Sin sesión: la clave identifica a la sede. Nunca devuelve datos de pacientes.
export async function GET(_req: Request, props: Params) {
  const params = await props.params;
  const info = await ReviewGateService.publicInfo(params.key).catch(() => null);
  if (!info) return NextResponse.json({ ok: false, error: "Enlace no válido." }, { status: 404 });
  return NextResponse.json({ ok: true, clinicName: info.clinicName, googleUrl: info.googleUrl });
}

export async function POST(req: Request, props: Params) {
  const params = await props.params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Elige una calificación de 1 a 5." }, { status: 400 });
  const result = await ReviewGateService.submit(params.key, parsed.data.score, parsed.data.comment).catch(() => null);
  if (!result) return NextResponse.json({ ok: false, error: "Enlace no válido." }, { status: 404 });
  return NextResponse.json({ ok: true, ...result });
}
