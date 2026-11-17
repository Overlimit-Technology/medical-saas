import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { listDebts } from "@/server/cash/CashService";
import { cashError } from "@/server/cash/http";

export const dynamic = "force-dynamic";

/** GET /api/caja/deudas -> cobros con saldo pendiente (monto y antigüedad). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, data: await listDebts(session) });
  } catch (error) {
    return cashError(error, "No se pudieron cargar las deudas.");
  }
}
