import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { SocialPostsService } from "@/server/crm/SocialPostsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET -> publicaciones preparadas para las redes de la sede. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN", "SECRETARY", "DOCTOR"], "LEADS");
    return NextResponse.json({ ok: true, items: await SocialPostsService.list(session) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar las publicaciones.");
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, item: await SocialPostsService.create(session, await req.json().catch(() => null), req) }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo guardar la publicación.");
  }
}
