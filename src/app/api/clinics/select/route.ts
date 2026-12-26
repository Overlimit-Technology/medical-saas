import { NextResponse } from "next/server";
import { homePathFor } from "@/lib/navigation";
import { cookies } from "next/headers";
import { readValidSession } from "@/server/auth/requireSession";
import { ClinicsService } from "@/server/clinics/ClinicsService";
import { createMgClinicToken } from "@/server/clinics/mgClinic";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const sessionCookie = (await cookies()).get("mg_session")?.value;
  const session = await readValidSession(sessionCookie);

  if (!session) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (session.mustChangePassword) {
    return NextResponse.json({ ok: false, error: "Debes cambiar tu contraseña." }, { status: 403 });
  }
  if (session.mfaSetup) {
    return NextResponse.json({ ok: false, error: "Debes activar el segundo factor (2FA) para continuar." }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { clinicId?: unknown } | null;
  const clinicId = typeof body?.clinicId === "string" ? body.clinicId : null;

  if (!clinicId) {
    return NextResponse.json({ ok: false, error: "Invalid clinicId" }, { status: 400 });
  }

  await ClinicsService.selectActiveClinic(session.userId, clinicId);

  const now = Math.floor(Date.now() / 1000);
  const token = await createMgClinicToken({
    userId: session.userId,
    clinicId,
    setAt: now,
    exp: session.exp, // aligned to mg_session
  });

  // Admins que nunca completaron el onboarding → flujo de configuración inicial
  let roleHome = homePathFor(session.role, session.isSuperAdmin === true);
  if (session.role === "ADMIN" && !session.isSuperAdmin) {
    const clinic = await prisma.clinic.findUnique({
      where: { id: clinicId },
      select: { onboardingCompletedAt: true },
    });
    if (!clinic?.onboardingCompletedAt) roleHome = "/onboarding";
  }

  const res = NextResponse.json({ ok: true, redirectTo: roleHome }, { status: 200 });

  res.cookies.set("mg_clinic", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(session.exp * 1000),
  });

  return res;
}
