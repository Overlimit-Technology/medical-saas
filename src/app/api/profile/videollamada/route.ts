import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { VideoCallService } from "@/server/video/VideoCallService";

export const dynamic = "force-dynamic";

const schema = z.object({ videoLink: z.string().max(600).nullable() });

/** PA08 · Cada profesional guarda su propio enlace de videollamada en esta sede. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);
    return NextResponse.json({ ok: true, videoLink: await VideoCallService.roomOf(session.clinicId, session.userId) });
  } catch (error) {
    return apiError(error, "No pudimos cargar tu enlace.");
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Revisa el enlace." }, { status: 400 });
    const saved = await VideoCallService.setRoom(session.clinicId, session.userId, parsed.data.videoLink, session.userId);
    return NextResponse.json({ ok: true, videoLink: saved.link, moved: saved.moved });
  } catch (error) {
    return apiError(error, "No pudimos guardar tu enlace.");
  }
}
