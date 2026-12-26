import { cookies } from "next/headers";
import Onboarding from "@/presentation/onboarding/Onboarding";
import { readMgSession } from "@/server/auth/mgSession";
import { readMgClinic } from "@/server/clinics/mgClinic";
import { prisma } from "@/lib/prisma";

export const metadata = { title: "Configuración inicial · Zensya" };
export const dynamic = "force-dynamic";

/**
 * /onboarding se puede abrir siempre para ver el flujo: solo guarda cuando hay un admin con su
 * clínica activa que aún no lo completó. En cualquier otro caso (o con ?preview=1) entra en
 * modo preview, sin tener que resetear la clínica.
 */
export default async function OnboardingPage(props: { searchParams: Promise<{ preview?: string }> }) {
  const searchParams = await props.searchParams;
  const forced = searchParams.preview === "1" || searchParams.preview === "true";
  return <Onboarding preview={forced || !(await canSave())} />;
}

async function canSave() {
  try {
    const session = await readMgSession((await cookies()).get("mg_session")?.value);
    if (!session || session.role !== "ADMIN") return false;
    const clinic = await readMgClinic((await cookies()).get("mg_clinic")?.value);
    if (!clinic || clinic.userId !== session.userId) return false;
    const row = await prisma.clinic.findUnique({
      where: { id: clinic.clinicId },
      select: { onboardingCompletedAt: true },
    });
    return Boolean(row && !row.onboardingCompletedAt);
  } catch {
    return false;
  }
}
