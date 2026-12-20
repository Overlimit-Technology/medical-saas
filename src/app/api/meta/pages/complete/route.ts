import { NextResponse } from "next/server";
import { z } from "zod";
import { toPublicConnection } from "@/server/chat-meta/metaConnections";
import { demoModeBlocked, errorResponse, requireMetaAdmin } from "@/server/chat-meta/metaApi";
import { completePageConnection } from "@/server/chat-meta/metaPages";
import { prisma } from "@/lib/prisma";
import { channelMonthlyFee } from "@/lib/meta/channelNumbers";
import { formatCLP } from "@/lib/format/clp";
import { loadSubscription } from "@/server/plans/EntitlementsService";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  channel: z.enum(["MESSENGER", "INSTAGRAM"]),
  code: z.string().min(8).max(2048).regex(/^[^\s]+$/),
  // 2.3: el administrador acepto el cargo mensual del canal (Esencial y Consulta).
  acceptFee: z.boolean().optional(),
});

// Conecta Messenger o Instagram con el code de Facebook Login for Business. Si el usuario administra
// varias paginas, responde needsSelection con la lista para elegir (POST /api/meta/pages/select).
export async function POST(req: Request) {
  try {
    const session = await requireMetaAdmin(req, { mutating: true });
    const blocked = demoModeBlocked();
    if (blocked) return blocked;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos del flujo de Meta." }, { status: 400 });
    const sub = await loadSubscription(session.clinicId);
    const fee = channelMonthlyFee(sub.planKey, parsed.data.channel);
    if (fee > 0 && !parsed.data.acceptFee) {
      return NextResponse.json(
        { ok: false, code: "FEE_REQUIRED", feeClp: fee, error: `Conectar ${parsed.data.channel === "INSTAGRAM" ? "Instagram" : "Messenger"} cuesta ${formatCLP(fee)} + IVA al mes en tu plan. Confírmalo para seguir.` },
        { status: 402 }
      );
    }
    const result = await completePageConnection({ clinicId: session.clinicId, userId: session.userId, channel: parsed.data.channel, code: parsed.data.code });
    const connection =
      fee > 0
        ? await prisma.metaConnection.update({ where: { id: result.connection.id }, data: { monthlyFeeClp: fee, feeAcceptedAt: new Date(), feeAcceptedByUserId: session.userId } })
        : result.connection;
    return NextResponse.json({
      ok: true,
      needsSelection: result.needsSelection,
      pages: result.pages,
      connection: toPublicConnection(connection),
    });
  } catch (error) {
    return errorResponse(error, "No se pudo completar la conexión con Meta.");
  }
}
