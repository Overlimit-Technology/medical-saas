"use client";

import { useRouter } from "next/navigation";
import AuthCardShell from "@/presentation/password/AuthCardShell";
import TwoFactorSetup from "./TwoFactorSetup";

/** PS06 · Pantalla obligatoria: configurar el 2FA antes de seguir (super-admin o Administración con la política activa). */
export default function ConfigureTwoFactor() {
  const router = useRouter();
  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => undefined);
    router.replace("/");
  };
  return (
    <AuthCardShell
      title="Activa tu segundo factor"
      lead="Tu cuenta debe entrar con un código de una app autenticadora además de la contraseña. Configúralo para continuar."
    >
      <TwoFactorSetup
        doneLabel="Continuar"
        onDone={() => {
          // La sesión ya se renovó sin la marca pendiente; el middleware lleva a la sede o a la consola.
          router.replace("/elegir-sede");
          router.refresh();
        }}
      />
      <button type="button" onClick={() => void logout()} className="text-center text-sm font-semibold text-ink-2 underline-offset-4 hover:underline">
        Cerrar sesión
      </button>
    </AuthCardShell>
  );
}
