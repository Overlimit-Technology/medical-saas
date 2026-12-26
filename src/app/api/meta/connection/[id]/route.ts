import { NextResponse } from "next/server";
import { z } from "zod";
import { setConnectionPreferences, toPublicConnection } from "@/server/chat-meta/metaConnections";
import { demoModeBlocked, errorResponse, requireMetaAdmin } from "@/server/chat-meta/metaApi";
import { AuditService } from "@/server/audit/AuditService";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({ label: z.string().max(80).nullable().optional(), isDefault: z.literal(true).optional() })
  .refine((v) => v.label !== undefined || v.isDefault !== undefined, "Nada que cambiar.");

/** 2.3 · Nombre del numero y numero por defecto de la sede. Solo ADMIN (cambia una integracion). */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireMetaAdmin(req, { mutating: true });
    const blocked = demoModeBlocked();
    if (blocked) return blocked;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const row = await setConnectionPreferences(session.clinicId, params.id, parsed.data);
    if (!row) return NextResponse.json({ ok: false, error: "No encontramos esa conexión en la sede." }, { status: 404 });
    await AuditService.record({
      clinicId: session.clinicId,
      actorId: session.userId,
      actorName: null,
      module: "configuracion",
      action: "meta_connection_preferences",
      entityType: "meta_connection",
      entityId: row.id,
      summary: parsed.data.isDefault ? `Número por defecto: ${row.label ?? row.displayPhoneNumber ?? row.id}` : `Nombre del número: ${row.label ?? "sin nombre"}`,
      detail: null,
    }).catch(() => undefined);
    return NextResponse.json({ ok: true, connection: toPublicConnection(row) });
  } catch (error) {
    return errorResponse(error, "No se pudo guardar el número.");
  }
}
