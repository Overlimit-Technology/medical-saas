"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { loginSchema } from "@/domain/auth/schemas/login.schema";
import { LoginUseCase } from "@/domain/auth/usecases/LoginUseCase";
import { AuthRepositoryHttp, verifyTwoFactorLogin } from "@/data/auth/AuthRepository";
import { TwoFactorRequiredError } from "@/domain/auth/errors";
import type { User } from "@/domain/auth/entities/User";

type FieldErrors = Partial<Record<"email" | "password" | "code", string>>;

function nextPathFor(user: User) {
  if (user.mustChangePassword) return "/cambiar-clave";
  if (user.mfaSetup) return "/configurar-2fa";
  return user.isSuperAdmin ? "/super-admin" : "/elegir-sede";
}

export function useLoginViewModel() {
  const router = useRouter();

  const useCase = useMemo(() => {
    const repo = new AuthRepositoryHttp();
    return new LoginUseCase(repo);
  }, []);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  // PS06: segundo paso (código de la app o de recuperación).
  const [twoFactor, setTwoFactor] = useState<{ canRemember: boolean } | null>(null);
  const [code, setCode] = useState("");
  const [remember, setRemember] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  function clearErrors() {
    setFormError(null);
    setFieldErrors({});
  }

  async function submit() {
    clearErrors();
    setNotice(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const flat = parsed.error.flatten();
      setFieldErrors({
        email: flat.fieldErrors.email?.[0],
        password: flat.fieldErrors.password?.[0],
      });
      return;
    }

    setLoading(true);
    try {
      const user = await useCase.execute(parsed.data);
      router.push(nextPathFor(user));
    } catch (error) {
      if (error instanceof TwoFactorRequiredError) {
        setTwoFactor({ canRemember: error.canRemember });
        setCode("");
        setRemember(false);
        return;
      }
      setFormError(
        error instanceof Error ? error.message : "No se pudo iniciar sesión. Intenta nuevamente."
      );
    } finally {
      setLoading(false);
    }
  }

  async function submitCode() {
    clearErrors();
    const clean = code.trim();
    if (clean.replace(/[\s-]/g, "").length < 6) {
      setFieldErrors({ code: "Escribe el código de 6 dígitos o un código de recuperación." });
      return;
    }
    setLoading(true);
    try {
      const result = await verifyTwoFactorLogin({ code: clean, remember: Boolean(twoFactor?.canRemember && remember) });
      if (result.usedRecoveryCode) {
        // Se ve un instante antes de navegar; en Mi cuenta › Seguridad puede generar códigos nuevos.
        setNotice(`Entraste con un código de recuperación. Te quedan ${result.recoveryLeft}.`);
      }
      router.push(nextPathFor(result.user));
    } catch (error) {
      const err = error as Error & { code?: string };
      if (err.code === "EXPIRED" || err.code === "LOCKED") {
        setTwoFactor(null);
        setPassword("");
        setFormError(err.message);
        return;
      }
      setFieldErrors({ code: err.message });
    } finally {
      setLoading(false);
    }
  }

  function cancelTwoFactor() {
    setTwoFactor(null);
    setCode("");
    setPassword("");
    clearErrors();
  }

  return {
    state: { email, password, loading, formError, fieldErrors, twoFactor, code, remember, notice },
    actions: { setEmail, setPassword, submit, clearErrors, setCode, setRemember, submitCode, cancelTwoFactor },
  };
}
