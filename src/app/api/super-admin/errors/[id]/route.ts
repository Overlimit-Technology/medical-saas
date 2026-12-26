import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSuperAdmin } from "@/server/super-admin/guard";
import { setErrorResolved } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

const schema = z.object({ resolved: z.boolean() });

/** PATCH /api/super-admin/errors/:id · marca un error como resuelto (o lo reabre). Si vuelve a pasar, se reabre solo. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
  const found = await setErrorResolved(params.id, parsed.data.resolved);
  if (!found) return NextResponse.json({ ok: false, error: "No se encontró el error." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
