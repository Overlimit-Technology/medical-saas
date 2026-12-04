"use client";

import { useState } from "react";
import { Lock, UserPlus } from "lucide-react";
import { CredentialsForm } from "@/presentation/common/SharedSessionSwitcher";
import { useConfirm } from "@/presentation/common/dialogs";

export type LockedProfile = { userId: string; name: string; role: string };

const ROLE_LABEL: Record<string, string> = { ADMIN: "Administrador", DOCTOR: "Profesional", SECRETARY: "Secretaria" };

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; requiresCode?: boolean };
  if (!res.ok || json.ok === false) {
    throw Object.assign(new Error(json.error ?? "No se pudo ingresar."), { requiresCode: json.requiresCode === true });
  }
}

/** Pantalla de bloqueo del equipo compartido: todo ingreso aqui exige contrasena. */
export default function SharedDeviceLock({
  profiles,
  onUseNormalLogin,
}: {
  profiles: LockedProfile[];
  onUseNormalLogin: () => void;
}) {
  const confirmDialog = useConfirm();
  const [selected, setSelected] = useState<LockedProfile | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // PS06: la persona tiene 2FA; el formulario pide también el código.
  const [needsCode, setNeedsCode] = useState(false);

  const submit = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      window.location.assign("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo ingresar.");
      if ((err as { requiresCode?: boolean }).requiresCode) setNeedsCode(true);
      setBusy(false);
    }
  };

  const leaveSharedMode = async () => {
    const ok = await confirmDialog({
      title: "Dejar de compartir este equipo",
      message: "Este equipo dejara de ser compartido y se olvidaran los perfiles guardados.",
      confirmLabel: "Continuar",
      tone: "danger",
    });
    if (!ok) return;
    await fetch("/api/auth/device", { method: "DELETE", credentials: "include" });
    window.location.reload();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-ink">
        <Lock className="h-4 w-4 text-accent-strong" />
        <h2 className="text-sm font-semibold">Equipo compartido bloqueado</h2>
      </div>
      <p className="text-sm text-ink-2">Elige tu perfil e ingresa tu contraseña para continuar.</p>

      {selected === null ? (
        <ul className="space-y-2">
          {profiles.map((profile) => (
            <li key={profile.userId}>
              <button
                type="button"
                onClick={() => { setError(null); setNeedsCode(false); setSelected(profile); }}
                className="flex w-full items-center gap-3 rounded-xl border border-line px-3 py-2.5 text-left hover:border-accent"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-sm font-semibold text-on-accent">
                  {profile.name.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{profile.name}</span>
                  <span className="block text-xs text-ink-2">{ROLE_LABEL[profile.role] ?? profile.role}</span>
                </span>
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => { setError(null); setNeedsCode(false); setSelected("new"); }}
              className="flex w-full items-center gap-3 rounded-xl border border-dashed border-line px-3 py-2.5 text-left text-sm text-ink-2 hover:border-accent"
            >
              <UserPlus className="h-4 w-4" /> Agregar otro profesional
            </button>
          </li>
        </ul>
      ) : selected === "new" ? (
        <CredentialsForm
          askEmail
          busy={busy}
          error={error}
          submitLabel="Ingresar"
          askCode={needsCode}
          onSubmit={(email, password, code) => void submit(() => post("/api/auth/device/add", { email, password, ...(code ? { code } : {}) }))}
        />
      ) : (
        <CredentialsForm
          busy={busy}
          error={error}
          submitLabel={`Ingresar como ${selected.name}`}
          askCode={needsCode}
          onSubmit={(_email, password, code) => void submit(() => post("/api/auth/switch", { userId: selected.userId, password, ...(code ? { code } : {}) }))}
        />
      )}

      {selected !== null && (
        <button type="button" onClick={() => setSelected(null)} className="text-xs text-ink-2 underline">
          Volver a la lista
        </button>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-xs text-ink-2">
        <button type="button" onClick={onUseNormalLogin} className="underline">Inicio de sesión normal</button>
        <button type="button" onClick={() => void leaveSharedMode()} className="underline">Quitar modo compartido de este equipo</button>
      </div>
    </div>
  );
}
