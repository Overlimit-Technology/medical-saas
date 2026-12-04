import ConfigureTwoFactor from "@/presentation/security/ConfigureTwoFactor";

export const dynamic = "force-dynamic";

/** PS06 · La política exige segundo factor y la persona aún no lo activa (el middleware la trae aquí). */
export default function ConfigureTwoFactorPage() {
  return <ConfigureTwoFactor />;
}
