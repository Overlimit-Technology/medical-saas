"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { useConfirm } from "@/presentation/common/dialogs";
import { toast } from "@/presentation/ui/toast";

type Policy = { require2faForAdmins: boolean; admins: number; adminsWithout2fa: number };

/** PS06 · Configuración › Seguridad: exigir el segundo factor (2FA) a las cuentas de Administración. */
export default function TwoFactorPolicyCard() {
  const confirm = useConfirm();
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/clinic-settings/two-factor", { credentials: "include", cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo cargar.");
      setPolicy(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (value: boolean) => {
    const ok = await confirm(
      value
        ? {
            title: "¿Exigir el segundo factor a Administración?",
            message:
              "Desde su próximo ingreso, cada cuenta de Administración de esta sede deberá entrar con un código de una app autenticadora. Quien no lo tenga activo tendrá que configurarlo antes de seguir.",
            confirmLabel: "Exigir 2FA",
          }
        : {
            title: "¿Dejar de exigir el segundo factor?",
            message: "Quien ya lo tiene activo lo mantiene; quien no, podrá entrar solo con su contraseña.",
            confirmLabel: "Dejar de exigir",
            tone: "danger",
          },
    );
    if (!ok) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/clinic-settings/two-factor", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ require2faForAdmins: value }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar.");
      setPolicy(json);
      toast(value ? "Listo: el 2FA es obligatorio para Administración." : "Listo: el 2FA ya no es obligatorio.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <KeyRound className="mt-0.5 h-5 w-5 text-accent-strong" aria-hidden />
          <div>
            <h2 className="text-base font-semibold text-ink">Exigir segundo factor (2FA) a Administración</h2>
            <p className="mt-1 max-w-[62ch] text-sm text-ink-2">
              Además de la contraseña, las cuentas de Administración entran con un código de 6 dígitos de una app autenticadora
              (Google Authenticator, Microsoft Authenticator, 1Password…). Cada persona lo activa en Mi cuenta › Seguridad.
            </p>
            {policy && policy.admins > 0 ? (
              <p className="mt-2 text-xs text-ink-3">
                {policy.adminsWithout2fa === 0
                  ? "Todas las cuentas de Administración ya lo tienen activo."
                  : `${policy.adminsWithout2fa} de ${policy.admins} cuentas de Administración aún no lo activan.`}
              </p>
            ) : null}
          </div>
        </div>
        {policy ? (
          <label htmlFor="require-2fa" className="flex cursor-pointer items-center gap-2 text-sm font-medium text-ink">
            <input
              id="require-2fa"
              type="checkbox"
              checked={policy.require2faForAdmins}
              disabled={saving}
              onChange={(e) => void toggle(e.target.checked)}
              className="h-4 w-4 accent-accent-mid"
            />
            {policy.require2faForAdmins ? "Exigido" : "No exigido"}
          </label>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="mt-3 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </section>
  );
}
