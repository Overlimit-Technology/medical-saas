"use client";

import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { Button, Card, Field, Input, useToast } from "@/presentation/ui";

/** Crear o cambiar el PIN propio. Es personal: abre las fichas de tus pacientes y sirve para autorizar reemplazos. */
export default function PinCard() {
  const toast = useToast();
  const [has, setHas] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void fetch("/api/clinical/pin", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setHas(Boolean(d?.item?.pinSet)))
      .catch(() => setHas(false));
  }, []);
  return (
    <Card className="flex max-w-xl flex-col gap-4 p-5">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-1 h-5 w-5 shrink-0 text-accent-strong" aria-hidden />
        <div>
          <h2 className="font-display text-base font-bold text-ink">Mi PIN {has === null ? "" : has ? "· creado" : "· falta crearlo"}</h2>
          <p className="text-sm text-ink-2">Abre las fichas de tus pacientes en un computador compartido y sirve para autorizar reemplazos. No se lo des a nadie: lo que se escriba con tu PIN queda a tu nombre.</p>
        </div>
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const res = await fetch("/api/clinical/pin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "set", password, pin }) }).catch(() => null);
          const d = await res?.json().catch(() => null);
          setBusy(false);
          if (!res?.ok) return setError(d?.error ?? "No se pudo guardar el PIN.");
          setHas(true);
          setPassword("");
          setPin("");
          toast({ tone: "success", message: "PIN guardado." });
        }}
      >
        <Field label={has ? "PIN nuevo" : "Elige un PIN"} hint="Entre 4 y 6 números, sin repetir ni seguir el orden (1234)." error={error}>
          <Input inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} style={{ WebkitTextSecurity: "disc" } as React.CSSProperties} />
        </Field>
        <Field label="Tu contraseña de Zensya">
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" loading={busy} disabled={pin.length < 4 || !password} className="self-start">{has ? "Cambiar PIN" : "Crear PIN"}</Button>
      </form>
    </Card>
  );
}
