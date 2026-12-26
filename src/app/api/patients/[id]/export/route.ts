import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/password";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { tellExported } from "@/server/clinical/CareAccess";
import { AuditService } from "@/server/audit/AuditService";
import { isRateLimitedShared } from "@/server/rateLimit/sharedRateLimit";
import { buildPatientExport, PatientNotFoundError } from "@/server/patients/PatientDataExport";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const bodySchema = z.object({ secret: z.string().min(4).max(200) });

/**
 * POST /api/patients/:id/export · Ley 21.719: todos los datos del paciente en un ZIP (JSON, con lo clínico descifrado).
 * Solo Administración. Pide el PIN clínico (o la contraseña si la persona no tiene PIN) en el mismo pedido,
 * queda en el Historial (Exportaciones) y en el registro de accesos de la ficha, y se avisa a quien atiende. Las notas
 * de salud mental van solo con su fecha: las entrega quien las escribió.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);

    if (await isRateLimitedShared(`patient-export:${session.userId}`, 10 * 60_000, 5)) {
      return NextResponse.json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }, { status: 429 });
    }

    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Ingresa tu PIN o tu contraseña." }, { status: 400 });

    const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { clinicalPinHash: true, passwordHash: true } });
    const hash = user?.clinicalPinHash ?? user?.passwordHash ?? null;
    const valid = hash ? await verifyPassword(parsed.data.secret, hash) : false;
    if (!valid) {
      await AuditService.record(
        {
          clinicId: session.clinicId,
          actorId: session.userId,
          module: "datos",
          action: "export_denied",
          summary: "Intento de exportar los datos de un paciente con PIN o contraseña incorrectos",
          entityType: "Patient",
          entityId: params.id,
          security: true,
        },
        req,
      );
      return NextResponse.json(
        { ok: false, error: user?.clinicalPinHash ? "El PIN no es correcto." : "La contraseña no es correcta.", code: "BAD_SECRET" },
        { status: 403 },
      );
    }

    const actor = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true, profile: { select: { firstName: true, lastName: true } } } });
    const exportedBy = `${actor?.profile?.firstName ?? ""} ${actor?.profile?.lastName ?? ""}`.trim() || actor?.email || session.userId;
    const result = await buildPatientExport({ clinicId: session.clinicId, patientId: params.id, userId: session.userId, exportedBy });

    await AuditService.record(
      {
        clinicId: session.clinicId,
        actorId: session.userId,
        module: "datos",
        action: "export",
        summary: `Exportó todos los datos de ${result.patientName} (Ley 21.719)`,
        entityType: "Patient",
        entityId: params.id,
        detail: Object.entries(result.counts)
          .filter(([, n]) => n > 0)
          .map(([file, n]) => `${file}=${n}`)
          .join(" "),
        security: true,
      },
      req,
    );
    await ClinicalAccessService.log({
      clinicId: session.clinicId,
      patientId: params.id,
      userId: session.userId,
      action: "EXPORT",
      resource: "patient.export",
      resourceId: params.id,
      req,
    });
    await tellExported(session, params.id, result.patientName, result.reserved.map((r) => r.authorId));

    return new NextResponse(Buffer.from(result.zip), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${result.fileName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof PatientNotFoundError) return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    return clinicalError(error, "No se pudo exportar los datos del paciente.");
  }
}
