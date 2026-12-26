import { NextResponse } from "next/server";
import { z } from "zod";
import { TaskRequestService } from "@/server/crm/TaskRequestService";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ key: string }> };

const bodySchema = z.object({
  title: z.string().trim().min(3, "Escribe qué necesitas (mínimo 3 letras).").max(160),
  details: z.string().max(1000).optional().default(""),
  requesterName: z.string().trim().min(2, "Escribe tu nombre.").max(120),
  requesterContact: z.string().max(120).optional().default(""),
});

// Sin sesión: la clave identifica a la sede. Nunca devuelve datos de pacientes.
export async function GET(_req: Request, props: Params) {
  const params = await props.params;
  const info = await TaskRequestService.publicInfo(params.key).catch(() => null);
  if (!info) return NextResponse.json({ ok: false, error: "Enlace no válido." }, { status: 404 });
  return NextResponse.json({ ok: true, clinicName: info.clinicName });
}

export async function POST(req: Request, props: Params) {
  const params = await props.params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Revisa el formulario." }, { status: 400 });
  const result = await TaskRequestService.submit(params.key, parsed.data).catch(() => null);
  if (!result) return NextResponse.json({ ok: false, error: "Enlace no válido." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
