import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { cashError } from "@/server/cash/http";
import { cancelCharge, chargeStatus, reverseCharge } from "@/server/pos/PosService";

export const dynamic = "force-dynamic";

/** GET -> estado del intento (consulta al proveedor y marca el timeout si corresponde). */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, data: await chargeStatus(session, params.id) });
  } catch (error) {
    return cashError(error, "No se pudo consultar el cobro.");
  }
}

/** POST {action: cancel | reverse} */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const parsed = z.object({ action: z.enum(["cancel", "reverse"]) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Acción inválida." }, { status: 400 });
    if (parsed.data.action === "cancel") return NextResponse.json({ ok: true, data: await cancelCharge(session, params.id) });
    return NextResponse.json({ ok: true, data: await reverseCharge(session, params.id) });
  } catch (error) {
    return cashError(error, "No se pudo completar.");
  }
}
