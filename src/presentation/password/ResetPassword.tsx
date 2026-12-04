"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, KeyRound, TriangleAlert } from "lucide-react";
import { Button, Field, Input } from "@/presentation/ui";
import AuthCardShell from "./AuthCardShell";

const MIN = 8;

/** PS08 · Paso 2: elegir la contraseña nueva con el enlace del correo. */
export default function ResetPassword({ token, usable }: { token: string; usable: boolean }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ password?: string; confirm?: string }>({});
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(!usable);

  async function submit() {
    setError(null);
    const errs: typeof fieldErrors = {};
    if (password.length < MIN) errs.password = `Mínimo ${MIN} caracteres.`;
    if (confirm !== password) errs.confirm = "Las contraseñas no coinciden.";
    setFieldErrors(errs);
    if (Object.keys(errs).length) return;
    setLoading(true);
    try {
      const res = await fetch("/api/auth/password-reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        const message = data?.error ?? "No se pudo cambiar la contraseña.";
        if (/enlace/i.test(message)) setExpired(true);
        throw new Error(message);
      }
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cambiar la contraseña.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <AuthCardShell title="Listo, ya tienes contraseña nueva">
        <div role="status" className="flex items-start gap-3 rounded-xl border border-line bg-surface-2 p-4">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />
          <p className="text-sm text-ink">Por seguridad cerramos las sesiones que tenías abiertas. Entra con tu contraseña nueva.</p>
        </div>
        <Link
          href="/login"
          className="inline-flex h-12 items-center justify-center rounded-full bg-accent px-6 font-display text-[15px] font-medium text-on-accent"
        >
          Ir a iniciar sesión
        </Link>
      </AuthCardShell>
    );
  }

  if (expired) {
    return (
      <AuthCardShell title="Este enlace ya no sirve">
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-line bg-surface-2 p-4">
          <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
          <p className="text-sm text-ink">
            Los enlaces sirven una sola vez y vencen a los 30 minutos. Si pediste más de uno, solo vale el último. Pide uno nuevo.
          </p>
        </div>
        <Link
          href="/recuperar-clave"
          className="inline-flex h-12 items-center justify-center rounded-full bg-accent px-6 font-display text-[15px] font-medium text-on-accent"
        >
          Pedir un enlace nuevo
        </Link>
        <Link href="/login" className="inline-flex items-center justify-center gap-2 text-sm font-semibold text-accent-strong hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Volver a iniciar sesión
        </Link>
      </AuthCardShell>
    );
  }

  return (
    <AuthCardShell title="Crea tu contraseña nueva" lead="Al guardarla se cerrarán las sesiones que tengas abiertas en otros equipos.">
      {error ? (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <form
        className="flex flex-col gap-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {/* Campo oculto para que el gestor de contraseñas asocie la nueva clave a la cuenta. */}
        <input type="text" name="username" autoComplete="username" hidden readOnly />
        <Field label="Contraseña nueva" hint={`Mínimo ${MIN} caracteres.`} error={fieldErrors.password}>
          <Input
            id="newPassword"
            type="password"
            icon={KeyRound}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
            autoFocus
          />
        </Field>
        <Field label="Repite la contraseña nueva" error={fieldErrors.confirm}>
          <Input
            id="confirmPassword"
            type="password"
            icon={KeyRound}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            disabled={loading}
          />
        </Field>
        <Button type="submit" size="lg" fullWidth loading={loading}>
          {loading ? "Guardando…" : "Guardar contraseña"}
        </Button>
      </form>
    </AuthCardShell>
  );
}
