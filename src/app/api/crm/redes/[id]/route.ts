import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { SocialPostsService } from "@/server/crm/SocialPostsService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
async function editor() {
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"], "LEADS");
  return session;
}

/** PUT -> guarda texto, redes, imagen y fecha. */
export async function PUT(req: Request, { params }: Ctx) {
  try {
    return NextResponse.json({ ok: true, item: await SocialPostsService.update(await editor(), (await params).id, await req.json().catch(() => null), req) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo guardar la publicación.");
  }
}

/** PATCH { published } -> marca que ya se publicó, o lo deshace. */
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const { published } = z.object({ published: z.boolean() }).strict().parse(await req.json().catch(() => null));
    return NextResponse.json({ ok: true, item: await SocialPostsService.setPublished(await editor(), (await params).id, published, req) });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo cambiar la publicación.");
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    await SocialPostsService.remove(await editor(), (await params).id, req);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo borrar la publicación.");
  }
}
