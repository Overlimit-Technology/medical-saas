import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { cashError } from "@/server/cash/http";
import { startCharge } from "@/server/pos/PosService";

const schema = z.object({ saleId: z.string().min(1), terminalId: z.string().min(1), amount: z.coerce.number().int().positive(), idempotencyKey: z.string().min(8).max(80) });

/** POST /api/pos/cobros -> envía un cobro al terminal. El navegador nunca habla con el proveedor. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa los datos del cobro." }, { status: 400 });
    return NextResponse.json({ ok: true, data: await startCharge(session, parsed.data) }, { status: 201 });
  } catch (error) {
    return cashError(error, "No se pudo enviar el cobro a la máquina.");
  }
}
