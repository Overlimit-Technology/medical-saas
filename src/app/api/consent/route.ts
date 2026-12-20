import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { ConsentError, activeConsent, publishConsent } from "@/server/consent/ConsentService";

export const dynamic = "force-dynamic";

/** 2.6 · Texto vigente del consentimiento de la sede (lo ve todo el equipo: recepción lo lee al paciente). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    const consent = await activeConsent(session.clinicId);
    return NextResponse.json({ ok: true, version: consent.version, sections: consent.sections, createdAt: consent.createdAt, canEdit: session.role === "ADMIN" });
  } catch (error) {
    return apiError(error, "No se pudo cargar el consentimiento.");
  }
}

const bodySchema = z.object({ sections: z.array(z.object({ key: z.string(), title: z.string(), body: z.string() })).max(10) });

/** Publica una versión nueva. Solo Administración. Las aceptaciones anteriores conservan su versión. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const row = await publishConsent(session.clinicId, session.userId, parsed.data.sections);
    const consent = await activeConsent(session.clinicId);
    return NextResponse.json({ ok: true, version: row.version, sections: consent.sections, createdAt: consent.createdAt, canEdit: true });
  } catch (error) {
    if (error instanceof ConsentError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo publicar el consentimiento.");
  }
}
