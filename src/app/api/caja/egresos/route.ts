import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { addEntry } from "@/server/cash/CashService";
import { cashError } from "@/server/cash/http";

const schema = z.object({
  type: z.enum(["EXPENSE", "WITHDRAWAL", "INCOME"]),
  amount: z.coerce.number().int().positive(),
  method: z.enum(["CASH", "DEBIT", "CREDIT", "TRANSFER", "BONO", "OTHER"]).optional(),
  description: z.string().trim().min(1).max(200),
  categoryId: z.string().min(1).optional().nullable(),
  attachmentUrl: z.string().url().max(500).optional().nullable(),
});

/** POST /api/caja/egresos -> egreso, retiro de efectivo o ingreso suelto del turno abierto. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "CAJA", "create");
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa el monto y la descripción." }, { status: 400 });
    const entry = await addEntry(session, parsed.data);
    return NextResponse.json({ ok: true, data: { id: entry.id } }, { status: 201 });
  } catch (error) {
    return cashError(error, "No se pudo registrar el movimiento.");
  }
}
