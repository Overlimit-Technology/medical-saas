"use client";

import React from "react";
import Link from "next/link";
import { CalendarDays, Eye, EyeOff, KeyRound, ListChecks, Lock, Mail, ShieldCheck, Wallet } from "lucide-react";
import { Button, Field, Input } from "@/presentation/ui";
import { useLoginViewModel } from "./LoginViewModel";
import SharedDeviceLock, { type LockedProfile } from "./SharedDeviceLock";

const HIGHLIGHTS = [
  { icon: CalendarDays, label: "Agenda del día en un vistazo" },
  { icon: Wallet, label: "Cobros y caja sin planillas" },
  { icon: ListChecks, label: "Lo pendiente, como tareas" },
  { icon: ShieldCheck, label: "Fichas protegidas por ley" },
];

/** Entrar a Zensya (sesión 9): sistema de diseño, misma lógica (incluido el equipo compartido bloqueado). */
export default function Login() {
  const { state, actions } = useLoginViewModel();
  const [showPassword, setShowPassword] = React.useState(false);
  // Equipo compartido bloqueado: se muestra la pantalla de bloqueo en vez del login.
  const [lockedProfiles, setLockedProfiles] = React.useState<LockedProfile[]>([]);
  const [useNormalLogin, setUseNormalLogin] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/device", { credentials: "include", cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (cancelled || !json?.locked || !Array.isArray(json.profiles)) return;
        setLockedProfiles(json.profiles as LockedProfile[]);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const showLock = lockedProfiles.length > 0 && !useNormalLogin;

  return (
    <div className="min-h-dvh bg-canvas md:grid md:grid-cols-[minmax(380px,480px)_minmax(0,1fr)]">
      <main className="flex min-h-dvh items-center bg-surface px-6 py-10 sm:px-10 md:px-12">
        <div className="mx-auto w-full max-w-[384px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="https://i.imgur.com/Phz9XZE.png" alt="Zensya" className="mb-8 h-auto w-[200px] sm:w-[230px] dark:brightness-0 dark:invert" />
          <h1 className="font-display text-3xl font-bold text-ink">{state.twoFactor ? "Verifica que eres tú" : "Hola de nuevo"}</h1>
          <p className="mt-1.5 text-sm text-ink-2">
            {state.twoFactor ? "Escribe el código de 6 dígitos de tu app autenticadora." : "Entra con tu correo y tu contraseña."}
          </p>

          <div className="mt-8 flex flex-col gap-5">
            {showLock ? <SharedDeviceLock profiles={lockedProfiles} onUseNormalLogin={() => setUseNormalLogin(true)} /> : null}

            {!showLock && state.formError ? (
              <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">{state.formError}</p>
            ) : null}

            {!showLock && state.twoFactor ? (
              <form
                className="flex flex-col gap-5"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  actions.submitCode();
                }}
              >
                <Field label="Código de verificación" error={state.fieldErrors.code} hint="¿Perdiste el teléfono? Escribe uno de tus códigos de recuperación.">
                  <Input
                    id="code"
                    inputMode="text"
                    autoComplete="one-time-code"
                    icon={KeyRound}
                    placeholder="123 456"
                    maxLength={14}
                    value={state.code}
                    onChange={(e) => actions.setCode(e.target.value)}
                    disabled={state.loading}
                    autoFocus
                  />
                </Field>
                {state.twoFactor.canRemember ? (
                  <label className="flex items-center gap-2 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={state.remember}
                      onChange={(e) => actions.setRemember(e.target.checked)}
                      className="h-4 w-4 accent-accent-mid"
                    />
                    Recordar este equipo 30 días
                  </label>
                ) : null}
                {state.notice ? <p className="text-sm text-ink-2">{state.notice}</p> : null}
                <Button type="submit" size="lg" fullWidth loading={state.loading}>{state.loading ? "Verificando…" : "Verificar"}</Button>
                <button type="button" onClick={actions.cancelTwoFactor} className="text-center text-sm font-semibold text-ink-2 underline-offset-4 hover:underline">
                  Volver
                </button>
              </form>
            ) : null}

            {!showLock && !state.twoFactor ? (
              <form
                className="flex flex-col gap-5"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  actions.submit();
                }}
              >
                <Field label="Correo electrónico" error={state.fieldErrors.email}>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="username"
                    icon={Mail}
                    placeholder="nombre@clinica.cl"
                    value={state.email}
                    onChange={(e) => actions.setEmail(e.target.value)}
                    disabled={state.loading}
                    autoFocus
                  />
                </Field>
                <Field label="Contraseña" error={state.fieldErrors.password}>
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    icon={Lock}
                    placeholder="••••••••"
                    value={state.password}
                    onChange={(e) => actions.setPassword(e.target.value)}
                    disabled={state.loading}
                    trailing={
                      <button
                        type="button"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                      </button>
                    }
                  />
                </Field>
                <Button type="submit" size="lg" fullWidth loading={state.loading}>{state.loading ? "Entrando…" : "Entrar"}</Button>
                <p className="text-center text-sm">
                  <Link href="/recuperar-clave" className="font-semibold text-accent-strong underline-offset-4 hover:underline">
                    ¿Olvidaste tu contraseña?
                  </Link>
                </p>
              </form>
            ) : null}
          </div>
        </div>
      </main>

      <aside
        aria-hidden
        className="relative hidden overflow-hidden md:block"
        style={{
          backgroundImage:
            "linear-gradient(150deg, rgb(var(--rd-accent-strong) / 0.86) 0%, rgb(var(--rd-accent) / 0.72) 55%, rgb(var(--rd-accent) / 0.55) 100%), url('https://images.unsplash.com/photo-1764727291644-5dcb0b1a0375?auto=format&fit=crop&fm=jpg&q=80&w=1800')",
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      >
        <div className="flex h-full items-center px-12 py-12 text-white lg:px-16">
          <div className="max-w-[540px]">
            <h2 className="font-display text-4xl font-bold leading-tight lg:text-5xl">Tu clínica, más simple y ordenada.</h2>
            <p className="mt-4 max-w-[460px] text-lg leading-8 text-white/90">Agenda, pacientes, caja y fichas en un solo lugar, pensado para el día a día del equipo de salud.</p>
            <ul className="mt-10 grid grid-cols-2 gap-3">
              {HIGHLIGHTS.map(({ icon: Icon, label }) => (
                <li key={label} className="flex items-center gap-3 rounded-2xl border border-white/25 bg-white/10 px-4 py-3 backdrop-blur-sm">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15"><Icon className="h-4 w-4" /></span>
                  <span className="text-sm font-medium">{label}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </aside>
    </div>
  );
}
