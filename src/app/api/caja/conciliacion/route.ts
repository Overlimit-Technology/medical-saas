import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { cashError } from "@/server/cash/http";
import {
  addMachine,
  createMissingPayment,
  deleteMapping,
  importStatement,
  markReviewed,
  previewStatement,
  reconciliationScreen,
  setMachineActive,
  setTolerance,
} from "@/server/cash/ReconciliationService";
import { addDaysToDateString, chileDateString } from "@/lib/chileTime";

export const dynamic = "force-dynamic";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** 3.4 · GET /api/caja/conciliacion?from&to&machine → cruce del rango (por defecto, los últimos 7 días). */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const url = new URL(req.url);
    const today = chileDateString(new Date());
    const from = day.safeParse(url.searchParams.get("from")).success ? url.searchParams.get("from")! : addDaysToDateString(today, -6);
    const to = day.safeParse(url.searchParams.get("to")).success ? url.searchParams.get("to")! : today;
    const data = await reconciliationScreen(session, { from, to, machine: url.searchParams.get("machine") || null });
    return NextResponse.json({ ok: true, from, to, ...data });
  } catch (error) {
    return cashError(error, "No se pudo cargar la conciliación.");
  }
}

const custom = z.object({
  date: z.string().min(1).max(120),
  time: z.string().max(120).nullable().optional(),
  amount: z.string().min(1).max(120),
  authCode: z.string().max(120).nullable().optional(),
  last4: z.string().max(120).nullable().optional(),
  dateOrder: z.enum(["DMY", "YMD", "MDY"]).optional(),
});
// El archivo viaja en base64 (máximo 3 MB de archivo ≈ 4 MB de texto).
const file = z.string().min(4).max(4_200_000);

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preview"), base64: file }),
  z.object({
    action: z.literal("import"),
    base64: file,
    fileName: z.string().min(1).max(200),
    machineName: z.string().min(1).max(60),
    preset: z.enum(["transbank", "getnet", "bci", "klap"]).nullable().optional(),
    mappingId: z.string().max(60).nullable().optional(),
    custom: custom.nullable().optional(),
    saveAs: z.string().max(60).nullable().optional(),
  }),
  z.object({ action: z.literal("create"), lineId: z.string().min(1).max(60) }),
  z.object({ action: z.literal("review"), source: z.enum(["BANK", "ZENSYA"]), id: z.string().min(1).max(60), note: z.string().max(300).nullable().optional(), undo: z.boolean().optional() }),
  z.object({ action: z.literal("machine-add"), name: z.string().min(1).max(60) }),
  z.object({ action: z.literal("machine-active"), id: z.string().min(1).max(60), active: z.boolean() }),
  z.object({ action: z.literal("tolerance"), minutes: z.number().int().min(1).max(240) }),
  z.object({ action: z.literal("mapping-delete"), id: z.string().min(1).max(60) }),
]);

/** 3.4 · Acciones de la conciliación. Cambiar máquinas y tolerancia es solo de ADMIN (lo exige el servicio). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const b = parsed.data;
    switch (b.action) {
      case "preview":
        return NextResponse.json({ ok: true, preview: await previewStatement(session, b.base64) });
      case "import":
        return NextResponse.json({ ok: true, result: await importStatement(session, b) });
      case "create":
        return NextResponse.json({ ok: true, result: await createMissingPayment(session, b.lineId) });
      case "review":
        await markReviewed(session, b);
        return NextResponse.json({ ok: true });
      case "machine-add":
        return NextResponse.json({ ok: true, machine: await addMachine(session, b.name) });
      case "machine-active":
        await setMachineActive(session, b.id, b.active);
        return NextResponse.json({ ok: true });
      case "tolerance":
        return NextResponse.json({ ok: true, minutes: await setTolerance(session, b.minutes) });
      case "mapping-delete":
        await deleteMapping(session, b.id);
        return NextResponse.json({ ok: true });
    }
  } catch (error) {
    return cashError(error, "No se pudo completar.");
  }
}
