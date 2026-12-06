import { NextResponse } from "next/server";
import { AttentionSchemasService } from "@/server/clinical/AttentionSchemasService";
import { schemaAdminSession, schemaFail } from "@/server/clinical/attentionSchemasHttp";

export const dynamic = "force-dynamic";

// GET /api/attention-types/schemas -> XC13: tipos de atención de fábrica y si la sede ajustó sus campos.
export async function GET() {
  try {
    const session = await schemaAdminSession();
    const items = await AttentionSchemasService.list(session.clinicId);
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return schemaFail(error, "No se pudieron cargar las fichas.");
  }
}
