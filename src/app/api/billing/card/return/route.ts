import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { finishCardRegister } from "@/server/billing/SubscriptionBillingService";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** 3.5 · Vuelta desde Flow tras registrar la tarjeta (Flow vuelve con POST y el token; el simulado con GET). */
async function handle(req: Request) {
  const url = new URL(req.url);
  let token = url.searchParams.get("token");
  if (!token && req.method === "POST") {
    const form = await req.formData().catch(() => null);
    token = (form?.get("token") as string | null) ?? null;
  }
  const back = (status: "ok" | "error", msg: string) => NextResponse.redirect(new URL(`/configuracion/plan?tarjeta=${status}&msg=${encodeURIComponent(msg)}`, url.origin), 303);
  if (!token) return back("error", "Flow no devolvió el registro de la tarjeta.");
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { email: true } });
    const r = await finishCardRegister({ clinicId: session.clinicId, token: token.slice(0, 200), actor: { userId: session.userId, email: user?.email ?? "clinica" } });
    return back(r.ok ? "ok" : "error", r.message);
  } catch (e) {
    return back("error", e instanceof Error ? e.message : "No se pudo registrar la tarjeta.");
  }
}

export const GET = handle;
export const POST = handle;
