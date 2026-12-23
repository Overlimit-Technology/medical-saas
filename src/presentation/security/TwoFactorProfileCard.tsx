"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, Lock, ShieldCheck, ShieldOff } from "lucide-react";
import { Button, Field, Input, SidePanel } from "@/presentation/ui";
import { toast } from "@/presentation/ui/toast";
import TwoFactorSetup, { RecoveryCodes } from "./TwoFactorSetup";

type Status = { enabled: boolean; enabledAt: string | null; recoveryLeft: number; required: boolean };
type Panel = null | "setup" | "codes" | "disable";

function chileDate(iso: string) {
  return new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));
}

/** PS06 · Mi perfil › Seguridad: activar, regenerar códigos o desactivar el segundo factor propio. */
export default function TwoFactorProfileCard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/auth/two-factor", { credentials: "include", cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo cargar.");
      setStatus(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const close = () => {
    setPanel(null);
    void load();
  };

  return (
    <section aria-labelledby="two-factor-title" className="rounded-2xl border border-line bg-surface px-6 pb-6 pt-5 shadow-sm">
      <h2 id="two-factor-title" className="text-lg font-semibold text-ink">
        Segundo factor (2FA)
      </h2>
      <p className="mt-1 max-w-[62ch] text-sm text-ink-2">
        Además de tu contraseña, al entrar se pide un código de 6 dígitos de una app autenticadora en tu teléfono. Así nadie entra a
        tu cuenta solo con tu contraseña.
      </p>
      {error ? (
        <div role="alert" className="mt-3 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
          {error}{" "}
          <button type="button" onClick={() => void load()} className="font-semibold underline">
            Reintentar
          </button>
        </div>
      ) : null}
      {!status && !error ? <div className="mt-3 h-16 animate-pulse rounded-xl bg-surface-2" aria-label="Cargando" /> : null}
      {status ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-4">
          <div className="flex items-start gap-3">
            {status.enabled ? <ShieldCheck className="mt-0.5 h-5 w-5 text-success" aria-hidden /> : <ShieldOff className="mt-0.5 h-5 w-5 text-ink-3" aria-hidden />}
            <div>
              <p className="text-sm font-medium text-ink">
                {status.enabled ? `Activo desde el ${chileDate(status.enabledAt!)}` : status.required ? "Tu cuenta debe tenerlo activo" : "No está activo"}
              </p>
              <p className="mt-0.5 text-xs text-ink-3">
                {status.enabled
                  ? `Te quedan ${status.recoveryLeft} de 10 códigos de recuperación.${status.required ? " Es obligatorio para tu cuenta." : ""}`
                  : "Necesitas una app autenticadora en tu teléfono."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {status.enabled ? (
              <>
                <Button variant="secondary" size="sm" icon={KeyRound} onClick={() => setPanel("codes")}>
                  Códigos nuevos
                </Button>
                {!status.required ? (
                  <Button variant="ghost" size="sm" onClick={() => setPanel("disable")}>
                    Desactivar
                  </Button>
                ) : null}
              </>
            ) : (
              <Button size="sm" icon={ShieldCheck} onClick={() => setPanel("setup")}>
                Activar
              </Button>
            )}
          </div>
        </div>
      ) : null}

      <SidePanel modal open={panel === "setup"} onClose={close} title="Activar segundo factor" description="Toma menos de un minuto.">
        {panel === "setup" ? (
          <TwoFactorSetup
            onDone={() => {
              toast("Listo: el segundo factor quedó activo.");
              close();
            }}
          />
        ) : null}
      </SidePanel>
      <SidePanel modal open={panel === "codes"} onClose={close} title="Códigos de recuperación nuevos" description="Los anteriores dejan de servir.">
        {panel === "codes" ? <RegenerateCodes onDone={close} /> : null}
      </SidePanel>
      <SidePanel modal open={panel === "disable"} onClose={close} title="Desactivar segundo factor">
        {panel === "disable" ? (
          <DisableTwoFactor
            onDone={() => {
              toast("Se desactivó el segundo factor.");
              close();
            }}
          />
        ) : null}
      </SidePanel>
    </section>
  );
}

function PasswordStep({ submitLabel, busy, error, onSubmit, tone }: { submitLabel: string; busy: boolean; error: string | null; onSubmit: (password: string) => void; tone?: "danger" }) {
  const [password, setPassword] = useState("");
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(password);
      }}
    >
      <Field label="Tu contraseña actual" error={error ?? undefined}>
        <Input type="password" autoComplete="current-password" icon={Lock} value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} autoFocus />
      </Field>
      <Button type="submit" variant={tone === "danger" ? "danger" : "primary"} loading={busy} fullWidth>
        {submitLabel}
      </Button>
    </form>
  );
}

function RegenerateCodes({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  const submit = async (password: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/two-factor/recovery-codes", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudieron generar.");
      setCodes(data.recoveryCodes);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron generar.");
    } finally {
      setBusy(false);
    }
  };

  if (codes) return <RecoveryCodes codes={codes} copied={copied} setCopied={setCopied} saved={saved} setSaved={setSaved} onDone={onDone} doneLabel="Listo" />;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-2">Se generan 10 códigos nuevos y los que tenías dejan de servir. Confirma con tu contraseña.</p>
      <PasswordStep submitLabel="Generar códigos nuevos" busy={busy} error={error} onSubmit={(p) => void submit(p)} />
    </div>
  );
}

function DisableTwoFactor({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (password: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/two-factor/disable", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo desactivar.");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo desactivar.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-2">Tu cuenta quedará protegida solo con la contraseña. Puedes volver a activarlo cuando quieras.</p>
      <PasswordStep submitLabel="Desactivar segundo factor" tone="danger" busy={busy} error={error} onSubmit={(p) => void submit(p)} />
    </div>
  );
}
