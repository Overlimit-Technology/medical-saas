"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, LockKeyhole, ShieldCheck } from "lucide-react";
import { useConfirm } from "@/presentation/common/dialogs";
import { toast } from "@/presentation/ui/toast";

type SecurityState = { locked: boolean; lockedUntil: string | null; twoFactorEnabled: boolean };

function chileTime(iso: string) {
  return new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(iso),
  );
}

/**
 * Seguridad de acceso de una persona del equipo (PS07). Solo la ve Administración: si la API responde 403
 * la tarjeta no se muestra. Permite desbloquear el ingreso después de varios intentos fallidos y (PS06)
 * reiniciar el segundo factor si la persona perdió su teléfono.
 */
export default function AccountSecurityCard({ userId, name }: { userId: string; name: string }) {
  const confirm = useConfirm();
  const [state, setState] = useState<SecurityState | null>(null);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/users/${userId}/security`, { cache: "no-store", credentials: "include" });
      if (res.status === 403 || res.status === 404) {
        setHidden(true);
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo cargar.");
      setState({ locked: Boolean(data.locked), lockedUntil: data.lockedUntil ?? null, twoFactorEnabled: Boolean(data.twoFactorEnabled) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar.");
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const unlock = async () => {
    const ok = await confirm({
      title: `¿Desbloquear el ingreso de ${name}?`,
      message: "Podrá volver a intentar iniciar sesión de inmediato. Si no reconoce los intentos fallidos, pídele que cambie su contraseña.",
      confirmLabel: "Desbloquear",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/users/${userId}/security`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unlock" }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo desbloquear.");
      setState((s) => (s ? { ...s, locked: false, lockedUntil: null } : s));
      toast(`Listo: ${name} ya puede iniciar sesión.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo desbloquear.");
    } finally {
      setBusy(false);
    }
  };

  const resetTwoFactor = async () => {
    const ok = await confirm({
      title: `¿Reiniciar el segundo factor de ${name}?`,
      message:
        "Úsalo si perdió o cambió su teléfono. Se borra su código de la app y sus códigos de recuperación, y se cierran sus sesiones abiertas. La próxima vez entrará solo con su contraseña (si la sede exige 2FA, deberá configurarlo de nuevo). Queda en el historial.",
      confirmLabel: "Reiniciar 2FA",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/users/${userId}/security`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset2fa" }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo reiniciar.");
      setState((s) => (s ? { ...s, twoFactorEnabled: false } : s));
      toast(`Listo: se reinició el segundo factor de ${name}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo reiniciar.");
    } finally {
      setBusy(false);
    }
  };

  if (hidden) return null;

  return (
    <section aria-labelledby="account-security-title" className="rounded-2xl border border-line bg-surface px-6 pb-6 pt-5 shadow-sm">
      <h2 id="account-security-title" className="text-lg font-semibold text-ink">
        Seguridad de acceso
      </h2>
      {error && (
        <div role="alert" className="mt-3 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
          {error}{" "}
          <button type="button" onClick={() => void load()} className="font-semibold underline">
            Reintentar
          </button>
        </div>
      )}
      {!state && !error ? (
        <div className="mt-3 h-14 animate-pulse rounded-xl bg-surface-2" aria-label="Cargando" />
      ) : state ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-4">
          <div className="flex items-start gap-3">
            {state.locked ? (
              <LockKeyhole className="mt-0.5 h-5 w-5 text-danger" aria-hidden />
            ) : (
              <ShieldCheck className="mt-0.5 h-5 w-5 text-success" aria-hidden />
            )}
            <div>
              <p className="text-sm font-medium text-ink">
                {state.locked ? "Ingreso bloqueado por intentos fallidos" : "Puede iniciar sesión"}
              </p>
              <p className="mt-0.5 text-xs text-ink-3">
                {state.locked && state.lockedUntil
                  ? `Se desbloquea solo a las ${chileTime(state.lockedUntil)}. También puedes desbloquearlo ahora.`
                  : "Después de 5 intentos fallidos el ingreso se bloquea 15 minutos."}
              </p>
            </div>
          </div>
          {state.locked && (
            <button
              type="button"
              onClick={() => void unlock()}
              disabled={busy}
              className="rounded-full bg-accent px-4 py-2 text-xs font-semibold text-on-accent transition-all disabled:bg-ink-3"
            >
              {busy ? "Desbloqueando…" : "Desbloquear"}
            </button>
          )}
        </div>
      ) : null}
      {state ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-4">
          <div className="flex items-start gap-3">
            <KeyRound className={`mt-0.5 h-5 w-5 ${state.twoFactorEnabled ? "text-success" : "text-ink-3"}`} aria-hidden />
            <div>
              <p className="text-sm font-medium text-ink">
                {state.twoFactorEnabled ? "Segundo factor (2FA) activo" : "Sin segundo factor (2FA)"}
              </p>
              <p className="mt-0.5 text-xs text-ink-3">
                {state.twoFactorEnabled
                  ? "Al entrar pide un código de su app autenticadora. Si perdió el teléfono, puedes reiniciarlo."
                  : "Cada persona lo activa en Mi cuenta › Seguridad."}
              </p>
            </div>
          </div>
          {state.twoFactorEnabled && (
            <button
              type="button"
              onClick={() => void resetTwoFactor()}
              disabled={busy}
              className="rounded-full border border-danger/40 px-4 py-2 text-xs font-semibold text-danger transition-all hover:bg-danger-soft disabled:opacity-60"
            >
              Reiniciar 2FA
            </button>
          )}
        </div>
      ) : null}
    </section>
  );
}
