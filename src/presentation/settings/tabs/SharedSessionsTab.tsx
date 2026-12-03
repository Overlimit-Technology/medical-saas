"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { SHARED_ADMIN_WARNING } from "@/presentation/common/sharedSessionCopy";
import { useConfirm } from "@/presentation/common/dialogs";
import { useUnsavedChanges } from "@/presentation/common/useUnsavedChanges";

type SharedConfig = { enabled: boolean; idleMinutes: number; maxHours: number };

export default function SharedSessionsTab() {
  const confirmDialog = useConfirm();
  const [config, setConfig] = useState<SharedConfig | null>(null);
  const [draft, setDraft] = useState<{ idleMinutes: number; maxHours: number }>({ idleMinutes: 10, maxHours: 8 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const apply = (json: SharedConfig) => {
    setConfig({ enabled: json.enabled, idleMinutes: json.idleMinutes, maxHours: json.maxHours });
    setDraft({ idleMinutes: json.idleMinutes, maxHours: json.maxHours });
  };

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/clinic-settings/shared-sessions", { credentials: "include" });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "No se pudo cargar.");
      setConfig({ enabled: json.enabled, idleMinutes: json.idleMinutes, maxHours: json.maxHours });
      setDraft({ idleMinutes: json.idleMinutes, maxHours: json.maxHours });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (patch: Record<string, unknown>) => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch("/api/clinic-settings/shared-sessions", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "No se pudo guardar.");
      apply(json);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (enabled: boolean) => {
    const ok = enabled
      ? await confirmDialog({
          title: "Habilitar sesiones multiples para esta sede",
          message: SHARED_ADMIN_WARNING,
          confirmLabel: "Habilitar",
        })
      : await confirmDialog({
          title: "Desactivar el modo compartido",
          message: "Los equipos dejaran de permitir cambios de sesión y sus perfiles guardados dejaran de funcionar.",
          confirmLabel: "Desactivar",
          tone: "danger",
        });
    if (!ok) return;
    void save({ enabled });
  };

  useUnsavedChanges(Boolean(config) && (draft.idleMinutes !== config?.idleMinutes || draft.maxHours !== config?.maxHours));

  if (!config) return <p className="text-sm text-ink-2">{error ?? "Cargando..."}</p>;

  const idleInvalid = !Number.isInteger(draft.idleMinutes) || draft.idleMinutes < 2 || draft.idleMinutes > 60;
  const hoursInvalid = !Number.isInteger(draft.maxHours) || draft.maxHours < 1 || draft.maxHours > 12;
  const dirty = draft.idleMinutes !== config.idleMinutes || draft.maxHours !== config.maxHours;

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">Sesiones multiples en equipos compartidos</h2>
            <p className="mt-1 max-w-[62ch] text-sm text-ink-2">
              Permite que varios profesionales usen el mismo computador por turnos y cambien de sesión con un clic, sin
              cerrar y abrir sesión cada vez. Esta apagado por defecto y cada equipo se activa aparte desde el menu lateral.
            </p>
          </div>
          <label htmlFor="shared-enabled" className="flex cursor-pointer items-center gap-2 text-sm font-medium text-ink">
            <input
              id="shared-enabled"
              type="checkbox"
              checked={config.enabled}
              disabled={saving}
              onChange={(event) => toggle(event.target.checked)}
              className="h-4 w-4 accent-accent-mid"
            />
            {config.enabled ? "Habilitado" : "Deshabilitado"}
          </label>
        </div>

        <div className="mt-4 flex gap-2 rounded-xl border border-warning/30 bg-warning-soft p-3 text-xs leading-5 text-warning">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <p>{SHARED_ADMIN_WARNING}</p>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-4">
          <label htmlFor="shared-idle" className="flex flex-col gap-1 text-xs font-medium text-ink-2">
            Minutos de inactividad para bloquear (2 a 60)
            <input
              id="shared-idle"
              type="number"
              min={2}
              max={60}
              value={Number.isNaN(draft.idleMinutes) ? "" : draft.idleMinutes}
              onChange={(e) => setDraft((d) => ({ ...d, idleMinutes: e.target.valueAsNumber }))}
              className="h-10 w-48 rounded-xl border border-line bg-surface px-3 text-sm text-ink"
            />
          </label>
          <label htmlFor="shared-hours" className="flex flex-col gap-1 text-xs font-medium text-ink-2">
            Horas maximas sin reingresar la contraseña (1 a 12)
            <input
              id="shared-hours"
              type="number"
              min={1}
              max={12}
              value={Number.isNaN(draft.maxHours) ? "" : draft.maxHours}
              onChange={(e) => setDraft((d) => ({ ...d, maxHours: e.target.valueAsNumber }))}
              className="h-10 w-48 rounded-xl border border-line bg-surface px-3 text-sm text-ink"
            />
          </label>
          <button
            type="button"
            disabled={saving || !dirty || idleInvalid || hoursInvalid}
            onClick={() => void save({ idleMinutes: draft.idleMinutes, maxHours: draft.maxHours })}
            className="h-10 rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent disabled:opacity-50"
          >
            Guardar
          </button>
        </div>
        <p className="mt-2 text-[11px] text-ink-2">
          Los administradores de sede siempre reingresan su contraseña al volver a su perfil. Los cambios aplican a los
          equipos en su próxima acción.
        </p>

        {saved ? <p className="mt-3 text-sm text-success">Cambios guardados.</p> : null}
        {error ? <p className="mt-3 text-sm text-danger">{error}</p> : null}
      </section>
    </div>
  );
}
