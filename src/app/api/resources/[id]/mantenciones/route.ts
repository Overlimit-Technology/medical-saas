import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { MaintenanceService } from "@/server/resources/MaintenanceService";
import { resourceFail } from "@/server/resources/http";
import { chileDateString, chileLocalToDate } from "@/lib/chileTime";

export const dynamic = "force-dynamic";

const schema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(["PREVENTIVA", "CORRECTIVA", "CALIBRACION"]),
  provider: z.string().trim().max(120).nullish(),
  cost: z.number().int().min(0).max(1_000_000_000).nullish(),
  notes: z.string().trim().max(1000).nullish(),
});

/** F-029 · GET /api/resources/[id]/mantenciones → ficha, próxima fecha e historial. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "BOXES");
    return NextResponse.json({ ok: true, ...(await MaintenanceService.detail(session.clinicId, params.id)) });
  } catch (error) {
    return resourceFail(error, "No se pudo cargar la ficha del equipo.");
  }
}

/** F-029 · POST /api/resources/[id]/mantenciones {date, kind, provider?, cost?, notes?} → registrar una mantención hecha. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "BOXES", "edit");
    requireRole(session, ["ADMIN"], "BOXES");
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa la fecha y el tipo de mantención." }, { status: 400 });
    const d = parsed.data;
    const item = await MaintenanceService.record(
      session.clinicId,
      params.id,
      { performedAt: d.date === chileDateString(new Date()) ? new Date() : chileLocalToDate(d.date, "12:00"), kind: d.kind, provider: d.provider, cost: d.cost, notes: d.notes },
      session.userId,
    );
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return resourceFail(error, "No se pudo registrar la mantención.");
  }
}
