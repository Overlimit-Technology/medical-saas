"use client";

import React from "react";
import Image from "next/image";
import { KeyRound, Lock, LogOut } from "lucide-react";
import { Button, Card, Field, Input } from "@/presentation/ui";
import { useChangePasswordViewModel } from "./ChangePasswordViewModel";

/** Cambiar la contraseña temporal (sesión 9): sistema de diseño, misma lógica. */
export default function ChangePassword() {
  const { state, actions } = useChangePasswordViewModel();

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Image
            src="/images/branding/Zensya.png"
            alt="Zensya"
            width={280}
            height={80}
            className="h-16 w-auto object-contain dark:brightness-0 dark:invert"
            priority
          />
        </div>

        <Card className="flex flex-col gap-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-ink">Crea tu contraseña</h1>
            <p className="mt-1 text-sm text-ink-2">La que te dieron es temporal. Elige una nueva para seguir.</p>
          </div>

          {state.formError ? (
            <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
              {state.formError}
            </p>
          ) : null}

          <form
            className="flex flex-col gap-5"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              actions.submit();
            }}
          >
            <Field label="Contraseña actual" error={state.fieldErrors.currentPassword}>
              <Input
                id="currentPassword"
                type="password"
                icon={Lock}
                autoComplete="current-password"
                value={state.currentPassword}
                onChange={(e) => actions.setCurrentPassword(e.target.value)}
                disabled={state.loading}
                autoFocus
              />
            </Field>
            <Field label="Contraseña nueva" hint="Mínimo 8 caracteres." error={state.fieldErrors.newPassword}>
              <Input
                id="newPassword"
                type="password"
                icon={KeyRound}
                autoComplete="new-password"
                value={state.newPassword}
                onChange={(e) => actions.setNewPassword(e.target.value)}
                disabled={state.loading}
              />
            </Field>
            <Field label="Repite la contraseña nueva" error={state.fieldErrors.confirmPassword}>
              <Input
                id="confirmPassword"
                type="password"
                icon={KeyRound}
                autoComplete="new-password"
                value={state.confirmPassword}
                onChange={(e) => actions.setConfirmPassword(e.target.value)}
                disabled={state.loading}
              />
            </Field>
            <Button type="submit" size="lg" fullWidth loading={state.loading}>
              {state.loading ? "Guardando…" : "Guardar y entrar"}
            </Button>
          </form>

          <form action="/api/auth/logout" method="post" className="flex justify-center">
            <Button type="submit" variant="ghost" size="sm" icon={LogOut}>Cerrar sesión</Button>
          </form>
        </Card>

        <p className="mt-6 text-center text-xs text-ink-3">© {new Date().getFullYear()} Zensya</p>
      </div>
    </div>
  );
}
