import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { closeShift, createRegister, handoverShift, openShift, shiftOverview } from "@/server/cash/CashService";
import { cashError } from "@/server/cash/http";

export const dynamic = "force-dynamic";

const amounts = z.record(z.string(), z.coerce.number().int().min(0));
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open"), registerId: z.string().min(1), openingAmount: z.coerce.number().int().min(0) }),
  z.object({ action: z.literal("close"), shiftId: z.string().min(1), counted: z.record(z.string(), z.coerce.number().int()), denominations: amounts.optional().nullable(), comment: z.string().max(500).optional().nullable() }),
  z.object({ action: z.literal("handover"), shiftId: z.string().min(1), toUserId: z.string().min(1), countedCash: z.coerce.number().int().min(0), note: z.string().max(300).optional().nullable() }),
  z.object({ action: z.literal("register"), name: z.string().min(1).max(60) }),
]);

/** GET -> turno abierto (o ?id=) con totales, esperado por medio y movimientos. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, data: await shiftOverview(session, new URL(req.url).searchParams.get("id")) });
  } catch (error) {
    return cashError(error, "No se pudo cargar la caja.");
  }
}

/** POST {action: open | close | handover | register} */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "CAJA", "create");
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa los datos." }, { status: 400 });
    const d = parsed.data;
    if (d.action === "open") return NextResponse.json({ ok: true, data: { shiftId: (await openShift(session, d)).id } }, { status: 201 });
    if (d.action === "close") return NextResponse.json({ ok: true, data: { shiftId: (await closeShift(session, d)).id } });
    if (d.action === "register") return NextResponse.json({ ok: true, data: await createRegister(session, d.name) }, { status: 201 });
    await handoverShift(session, d);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return cashError(error, "No se pudo completar la operación de caja.");
  }
}
