import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { cashError } from "@/server/cash/http";
import { listTerminals, saveTerminal, setDefaultTerminal, testTerminal } from "@/server/pos/PosService";

export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), id: z.string().optional().nullable(), name: z.string().min(1).max(60), providerTerminalId: z.string().min(1).max(80), registerId: z.string().optional().nullable(), active: z.boolean().optional() }),
  z.object({ action: z.literal("test"), id: z.string().min(1) }),
  z.object({ action: z.literal("default"), id: z.string().min(1).nullable() }),
]);

export async function GET() {
  try {
    const session = await requireClinicSession();
    return NextResponse.json({ ok: true, data: await listTerminals(session) });
  } catch (error) {
    return cashError(error, "No se pudieron cargar los terminales.");
  }
}

/** POST {action: save | test | default} */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa los datos del terminal." }, { status: 400 });
    const d = parsed.data;
    if (d.action === "save") return NextResponse.json({ ok: true, data: await saveTerminal(session, d) });
    if (d.action === "test") return NextResponse.json({ ok: true, data: await testTerminal(session, d.id) });
    await setDefaultTerminal(session, d.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return cashError(error, "No se pudo guardar.");
  }
}
