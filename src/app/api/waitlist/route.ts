import { NextResponse } from "next/server";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { WaitlistError, WaitlistService } from "@/server/waitlist/WaitlistService";

export const dynamic = "force-dynamic";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const addSchema = z.object({
  patientId: z.string().min(1).max(64),
  doctorId: z.string().min(1).max(64).nullish(),
  area: z.string().min(1).max(80).nullish(),
  fromDate: day,
  toDate: day,
  timePreference: z.enum(["any", "morning", "afternoon"]).default("any"),
  priority: z.number().int().min(0).max(2).default(0),
  notes: z.string().max(500).nullish(),
});

const fail = (error: unknown, fallback: string) =>
  error instanceof WaitlistError ? NextResponse.json({ ok: false, error: error.message }, { status: error.status }) : apiError(error, fallback);

/** PA16 · GET /api/waitlist?date=YYYY-MM-DD → inscritos activos (de ese día si se indica) y cupos recuperados. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["AGENDA"]);
    const date = new URL(req.url).searchParams.get("date");
    if (date && !day.safeParse(date).success) return NextResponse.json({ ok: false, error: "Fecha inválida." }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await WaitlistService.list(session.clinicId, { date: date ?? undefined })) });
  } catch (error) {
    return fail(error, "No se pudo cargar la lista de espera.");
  }
}

/** PA16 · POST /api/waitlist → inscribir a un paciente. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "create");
    requireRole(session, ["ADMIN"], ["AGENDA"]);
    // PS03: lista de espera desde Plus.
    await requireFeature(session.clinicId, "waitlist");
    const parsed = addSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const entry = await WaitlistService.add({ ...parsed.data, clinicId: session.clinicId, createdById: session.userId });
    return NextResponse.json({ ok: true, id: entry.id }, { status: 201 });
  } catch (error) {
    return fail(error, "No se pudo inscribir en la lista de espera.");
  }
}
