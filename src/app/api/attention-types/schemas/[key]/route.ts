import { NextResponse } from "next/server";
import { z } from "zod";
import { AttentionSchemasService } from "@/server/clinical/AttentionSchemasService";
import { schemaAdminSession, schemaFail } from "@/server/clinical/attentionSchemasHttp";

export const dynamic = "force-dynamic";

const saveSchema = z.object({
  blocks: z.array(z.unknown()).max(12),
  noteFormat: z.string().max(10).nullable().optional(),
  durationMinutes: z.number().int().min(5).max(480).nullable().optional(),
  baseVersion: z.number().int().min(0),
});

// GET /api/attention-types/schemas/:key -> ficha de fábrica, la de la sede y sus versiones.
export async function GET(_req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    const session = await schemaAdminSession();
    const item = await AttentionSchemasService.get(session.clinicId, decodeURIComponent(params.key));
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return schemaFail(error, "No se pudo cargar la ficha.");
  }
}

// PUT /api/attention-types/schemas/:key -> guarda una versión nueva del esquema de la sede.
export async function PUT(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    const session = await schemaAdminSession();
    const parsed = saveSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const item = await AttentionSchemasService.save({ clinicId: session.clinicId, userId: session.userId }, decodeURIComponent(params.key), parsed.data);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return schemaFail(error, "No se pudo guardar la ficha.");
  }
}

// DELETE /api/attention-types/schemas/:key?base=N -> vuelve a la ficha de fábrica (queda en el historial).
export async function DELETE(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  try {
    const session = await schemaAdminSession();
    const base = Number(new URL(req.url).searchParams.get("base"));
    if (!Number.isInteger(base) || base < 1) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const item = await AttentionSchemasService.reset({ clinicId: session.clinicId, userId: session.userId }, decodeURIComponent(params.key), base);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return schemaFail(error, "No se pudo volver a la ficha original.");
  }
}
