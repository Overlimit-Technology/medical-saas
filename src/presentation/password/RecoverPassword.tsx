"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Mail, MailCheck } from "lucide-react";
import { Button, Field, Input } from "@/presentation/ui";
import AuthCardShell from "./AuthCardShell";

/** PS08 · Paso 1: pedir el enlace para restablecer la contraseña. La respuesta es la misma exista o no la cuenta. */
export default function RecoverPassword() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit() {
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Escribe un correo válido.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/password-reset/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "No se pudo enviar. Inténtalo de nuevo.");
      setDone(data?.message ?? "Si el correo es de una cuenta de Zensya, te enviamos un enlace.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo enviar. Inténtalo de nuevo.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCardShell
      title="Recupera tu contraseña"
      lead={done ? undefined : "Escribe el correo con que entras a Zensya y te enviaremos un enlace para crear una nueva."}
    >
      {done ? (
        <div className="flex flex-col gap-4" role="status">
          <div className="flex items-start gap-3 rounded-xl border border-line bg-surface-2 p-4">
            <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent-strong" aria-hidden />
            <p className="text-sm text-ink">{done} El enlace sirve una sola vez y vence en 30 minutos.</p>
          </div>
          <Link href="/login" className="inline-flex items-center justify-center gap-2 text-sm font-semibold text-accent-strong hover:underline">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Volver a iniciar sesión
          </Link>
        </div>
      ) : (
        <form
          className="flex flex-col gap-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {error ? (
            <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
              {error}
            </p>
          ) : null}
          <Field label="Correo electrónico">
            <Input
              id="email"
              type="email"
              autoComplete="username"
              icon={Mail}
              placeholder="nombre@clinica.cl"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={loading}
              autoFocus
            />
          </Field>
          <Button type="submit" size="lg" fullWidth loading={loading}>
            {loading ? "Enviando…" : "Enviar enlace"}
          </Button>
          <Link href="/login" className="inline-flex items-center justify-center gap-2 text-sm font-semibold text-accent-strong hover:underline">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Volver a iniciar sesión
          </Link>
        </form>
      )}
    </AuthCardShell>
  );
}
