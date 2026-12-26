import ResetPassword from "@/presentation/password/ResetPassword";
import { isResetTokenUsable } from "@/server/auth/passwordReset";

export const dynamic = "force-dynamic";
export const metadata = { title: "Restablecer contraseña · Zensya", referrer: "no-referrer" };

/** PS08: revisa el enlace sin consumirlo; se consume al guardar la contraseña nueva. */
export default async function RestablecerClavePage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const usable = await isResetTokenUsable(params.token);
  return <ResetPassword token={params.token} usable={usable} />;
}
