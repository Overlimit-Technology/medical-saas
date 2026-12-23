"use client";

import { useState } from "react";
import { Lock } from "lucide-react";
import { Button, Input } from "@/presentation/ui";

/** Campo de PIN. Solo escucha cuando está enfocado: al lado se sigue usando el resto de la app. */
export default function PinEntry({ label, action = "Abrir", onSubmit, tone }: { label: string; action?: string; onSubmit: (pin: string) => Promise<string | null>; tone?: "secondary" }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-2"
      autoComplete="off"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || pin.length < 4) return;
        setBusy(true);
        setError(null);
        const problem = await onSubmit(pin);
        setPin("");
        setError(problem);
        setBusy(false);
      }}
    >
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
        {label}
        <span className="flex gap-2">
          {/* Texto tapado con CSS y no type=password: así el navegador no ofrece guardar el PIN en un equipo compartido. */}
          <Input
            autoFocus
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => {
              setError(null);
              setPin(e.target.value.replace(/\D/g, ""));
            }}
            className="w-full tracking-[0.5em]"
            style={{ WebkitTextSecurity: "disc" } as React.CSSProperties}
            aria-invalid={error ? true : undefined}
          />
          <Button type="submit" icon={Lock} variant={tone} loading={busy} disabled={pin.length < 4}>{action}</Button>
        </span>
      </label>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </form>
  );
}
