import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { FormTemplatesService } from "@/server/form-templates/FormTemplatesService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** PA07 · Versiones guardadas de una plantilla, con quién y cuándo. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN", "DOCTOR"]);
    const rows = await FormTemplatesService.versions(params.id, session.clinicId);
    const ids = Array.from(new Set(rows.map((r) => r.createdById).filter((x): x is string => Boolean(x))));
    const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } }) : [];
    const who = new Map(users.map((u) => [u.id, `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim() || u.email]));
    return NextResponse.json({ ok: true, items: rows.map((r) => ({ version: r.version, name: r.name, body: r.body, createdAt: r.createdAt.toISOString(), author: (r.createdById && who.get(r.createdById)) || "" })) });
  } catch (error) {
    return apiError(error, "No se pudieron cargar las versiones.");
  }
}
