import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { ClinicalVisitsService } from "@/server/clinical-visits/ClinicalVisitsService";
import { hasPermission } from "@/lib/permissions";
import { logClinicalAccess } from "@/server/audit/clinicalAccess";

const createSchema = z.object({
  patientId: z.string().min(1),
  appointmentId: z.string().min(1).optional().nullable(),
  startedAt: z.string().optional(),
});

function parseDate(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : date;
}

export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    if (
      session.role !== "DOCTOR" ||
      !hasPermission(session.role, session.permissions, "CLINICAL_VISITS", session.isSuperAdmin)
    ) {
      throw new Error("Acceso denegado.");
    }

    const { searchParams } = new URL(req.url);
    const patientId = searchParams.get("patientId");
    const from = parseDate(searchParams.get("from"));
    const to = parseDate(searchParams.get("to"));

    const items = await ClinicalVisitsService.list({
      clinicId: session.clinicId,
      doctorId: session.userId,
      patientId: patientId ?? undefined,
      from,
      to,
    });

    if (patientId && items.length) await logClinicalAccess(session, "atenciones", { patient: patientId });
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return apiError(error, "Failed to load clinical visits");
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "CLINICAL_VISITS", "create");
    if (
      session.role !== "DOCTOR" ||
      !hasPermission(session.role, session.permissions, "CLINICAL_VISITS", session.isSuperAdmin)
    ) {
      throw new Error("Acceso denegado.");
    }

    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
    }

    const startedAt = parseDate(parsed.data.startedAt);
    if (parsed.data.startedAt && !startedAt) {
      return NextResponse.json({ ok: false, error: "Invalid start date" }, { status: 400 });
    }

    const item = await ClinicalVisitsService.create({
      clinicId: session.clinicId,
      doctorId: session.userId,
      patientId: parsed.data.patientId,
      appointmentId: parsed.data.appointmentId ?? null,
      startedAt: startedAt ?? undefined,
      authorId: session.userId,
    });

    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return apiError(error, "Failed to start clinical visit");
  }
}
