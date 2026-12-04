"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download, KeyRound, Smartphone } from "lucide-react";
import { Button, Field, Input } from "@/presentation/ui";

type Phase = "loading" | "scan" | "codes" | "error";

/**
 * PS06 · Activar el segundo factor: 1) escanear el QR (o escribir el código a mano), 2) confirmar con un código
 * de la app y 3) guardar los 10 códigos de recuperación, que se muestran una sola vez.
 * Se usa en Mi perfil › Seguridad (panel lateral) y en /configurar-2fa cuando la política lo exige.
 */
export default function TwoFactorSetup({ onDone, doneLabel = "Listo, ya los guardé" }: { onDone: () => void; doneLabel?: string }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [qr, setQr] = useState<string | null>(null);
  const [manualKey, setManualKey] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/two-factor/setup", { method: "POST", credentials: "include" });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo preparar el código QR.");
        setQr(data.qrDataUrl);
        setManualKey(data.manualKey);
        setPhase("scan");
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo preparar el código QR.");
        setPhase("error");
      }
    })();
  }, []);

  const confirm = async () => {
    setError(null);
    const clean = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(clean)) {
      setError("Escribe los 6 dígitos que muestra la app.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/two-factor/enable", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: clean }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo activar.");
      setCodes(data.recoveryCodes ?? []);
      setPhase("codes");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo activar.");
    } finally {
      setBusy(false);
    }
  };

  if (phase === "loading") return <div className="h-64 animate-pulse rounded-2xl bg-surface-2" aria-label="Preparando el código QR" />;

  if (phase === "error") {
    return (
      <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
        {error}
      </p>
    );
  }

  if (phase === "codes") return <RecoveryCodes codes={codes} copied={copied} setCopied={setCopied} saved={saved} setSaved={setSaved} onDone={onDone} doneLabel={doneLabel} />;

  return (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-col gap-4 text-sm text-ink-2">
        <li className="flex gap-3">
          <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-accent-strong" aria-hidden />
          <span>
            Abre tu app autenticadora (Google Authenticator, Microsoft Authenticator, 1Password u otra) y escanea este código.
          </span>
        </li>
      </ol>
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-white p-4">
        {qr ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} alt="Código QR para la app autenticadora" width={220} height={220} className="h-[220px] w-[220px]" />
        ) : null}
      </div>
      <div>
        <p className="text-xs text-ink-3">¿No puedes escanear? Escribe este código en la app:</p>
        <p className="mt-1 select-all break-all rounded-xl bg-surface-2 px-3 py-2 font-mono text-sm tracking-wider text-ink">{manualKey}</p>
      </div>
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void confirm();
        }}
      >
        <Field label="Código de 6 dígitos que muestra la app" error={error ?? undefined}>
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            icon={KeyRound}
            placeholder="123 456"
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={busy}
          />
        </Field>
        <Button type="submit" loading={busy} fullWidth>
          {busy ? "Activando…" : "Activar segundo factor"}
        </Button>
      </form>
    </div>
  );
}

export function RecoveryCodes({
  codes,
  copied,
  setCopied,
  saved,
  setSaved,
  onDone,
  doneLabel,
}: {
  codes: string[];
  copied: boolean;
  setCopied: (v: boolean) => void;
  saved: boolean;
  setSaved: (v: boolean) => void;
  onDone: () => void;
  doneLabel: string;
}) {
  const text = `Códigos de recuperación de Zensya (cada uno sirve una sola vez)\n\n${codes.join("\n")}\n`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "zensya-codigos-de-recuperacion.txt";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-sm text-success">
        Segundo factor activo. Guarda estos códigos de recuperación en un lugar seguro.
      </div>
      <p className="text-sm text-ink-2">
        Si pierdes el teléfono, cada código te deja entrar <strong>una sola vez</strong> en lugar del código de la app. No los volverás a
        ver: cópialos o descárgalos ahora.
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-2xl bg-surface-2 p-4 font-mono text-sm tracking-wider text-ink" aria-label="Códigos de recuperación">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" icon={copied ? Check : Copy} onClick={() => void copy()}>
          {copied ? "Copiados" : "Copiar"}
        </Button>
        <Button variant="secondary" size="sm" icon={Download} onClick={download}>
          Descargar .txt
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="h-4 w-4 accent-accent-mid" />
        Ya guardé mis códigos de recuperación
      </label>
      <Button onClick={onDone} disabled={!saved} fullWidth>
        {doneLabel}
      </Button>
    </div>
  );
}
