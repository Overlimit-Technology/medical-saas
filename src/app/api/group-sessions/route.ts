import { NextResponse } from "next/server";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { GroupSessionService } from "@/server/group-sessions/GroupSessionService";
import { groupFail } from "@/server/group-sessions/http";

export const dynamic = "force-dynamic";


/** PA17 · GET /api/group-sessions?from=ISO&to=ISO → sesiones grupales del rango con sus inscritos. */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["AGENDA", "CLINICAL_VISITS"]);
    const url = new URL(req.url);
    const from = new Date(url.searchParams.get("from") ?? "");
    const to = new Date(url.searchParams.get("to") ?? "");
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > 62 * 86_400_000) {
      return NextResponse.json({ ok: false, error: "Rango inválido." }, { status: 400 });
    }
    return NextResponse.json({ ok: true, items: await GroupSessionService.list(session.clinicId, from, to) });
  } catch (error) {
    return groupFail(error, "No se pudieron cargar las sesiones grupales.");
  }
}

const createSchema = z.object({
  title: z.string().trim().min(1).max(120),
  doctorId: z.string().min(1).max(64),
  boxId: z.string().min(1).max(64),
  treatmentId: z.string().max(64).nullish(),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  capacity: z.number().int().min(2).max(50),
  notes: z.string().max(500).nullish(),
  // F-017: cupos libres en la reserva online.
  onlineBooking: z.boolean().optional(),
});

/** PA17 · POST /api/group-sessions → crea una sesión grupal. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "AGENDA", "create");
    requireRole(session, ["ADMIN"], ["AGENDA"]);
    // PS03: citas grupales desde Plus.
    await requireFeature(session.clinicId, "group_sessions");
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const d = parsed.data;
    const s = await GroupSessionService.create({ ...d, clinicId: session.clinicId, startAt: new Date(d.startAt), endAt: new Date(d.endAt) }, session.userId);
    return NextResponse.json({ ok: true, id: s.id }, { status: 201 });
  } catch (error) {
    return groupFail(error, "No se pudo crear la sesión grupal.");
  }
}
