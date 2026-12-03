import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { BoxesService } from "@/server/boxes/BoxesService";
import { prisma } from "@/lib/prisma";

const boxSchema = z.object({
  name: z.string().min(1),
});

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    const item = await prisma.box.findFirst({
      where: { id: params.id, clinicId: session.clinicId },
    });
    if (!item) {
      return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return apiError(error, "Failed to load box");
  }
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "BOXES", "edit");
    requireRole(session, ["ADMIN"], "BOXES");

    const body = await req.json();
    const parsed = boxSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
    }

    const item = await BoxesService.update(params.id, session.clinicId, parsed.data.name);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return apiError(error, "Failed to update box");
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "BOXES", "delete");
    requireRole(session, ["ADMIN"], "BOXES");

    const result = await BoxesService.remove(params.id, session.clinicId);
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    return apiError(error, "Failed to delete box");
  }
}
