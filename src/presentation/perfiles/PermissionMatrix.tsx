"use client";

import { ACTION_LABEL, PERMISSION_ACTIONS, USER_PERMISSIONS, normalizeActions, type ActionMap, type PermissionAction, type UserPermission } from "@/lib/permissions";
import { PERMISSION_HELP } from "@/lib/profiles";
import { cn } from "@/presentation/ui";

/** Acciones que se configuran dentro de un módulo (ver lo da el propio módulo). */
const SUB_ACTIONS = PERMISSION_ACTIONS.filter((a): a is Exclude<PermissionAction, "view"> => a !== "view");

export type AccessValue = { permissions: string[]; actions: ActionMap | null };

/** Sin mapa de acciones, un módulo concedido tiene todas sus acciones (así funciona lo de antes). */
function effective(value: AccessValue, perm: UserPermission): PermissionAction[] {
  const map = normalizeActions(value.actions);
  if (!map || !(perm in map)) return SUB_ACTIONS.slice();
  return map[perm] ?? [];
}

/**
 * Matriz de permisos: una fila por módulo y una columna por acción (ver, crear, editar, eliminar, exportar).
 * Ver es el permiso del módulo; las demás solo se pueden marcar si el módulo está visible.
 * Quien lo usa recibe siempre un valor completo y explícito.
 */
export function PermissionMatrix({
  value,
  onChange,
  baseRole,
  disabled,
}: {
  value: AccessValue;
  onChange: (next: AccessValue) => void;
  baseRole?: "SECRETARY" | "DOCTOR";
  disabled?: boolean;
}) {
  const granted = new Set(value.permissions);

  function emit(nextPerms: Set<string>, nextActions: Partial<Record<UserPermission, PermissionAction[]>>) {
    const perms = USER_PERMISSIONS.map((p) => p.key).filter((k) => nextPerms.has(k));
    const actions: ActionMap = {};
    for (const k of perms) actions[k] = nextActions[k] ?? effective({ permissions: perms, actions: null }, k);
    onChange({ permissions: perms, actions });
  }

  function toggleView(perm: UserPermission) {
    const perms = new Set(granted);
    const actions: Partial<Record<UserPermission, PermissionAction[]>> = {};
    if (perms.has(perm)) perms.delete(perm);
    else {
      perms.add(perm);
      actions[perm] = SUB_ACTIONS.slice();
    }
    emit(perms, { ...Object.fromEntries(USER_PERMISSIONS.map((p) => [p.key, effective(value, p.key)])), ...actions, ...(perms.has(perm) ? {} : { [perm]: [] }) });
  }

  function toggleAction(perm: UserPermission, action: PermissionAction) {
    const current = effective(value, perm);
    const next = current.includes(action) ? current.filter((a) => a !== action) : [...current, action];
    const all = Object.fromEntries(USER_PERMISSIONS.map((p) => [p.key, effective(value, p.key)])) as Partial<Record<UserPermission, PermissionAction[]>>;
    all[perm] = next;
    emit(granted, all);
  }

  function toggleRow(perm: UserPermission) {
    const allOn = SUB_ACTIONS.every((a) => effective(value, perm).includes(a));
    const all = Object.fromEntries(USER_PERMISSIONS.map((p) => [p.key, effective(value, p.key)])) as Partial<Record<UserPermission, PermissionAction[]>>;
    all[perm] = allOn ? [] : SUB_ACTIONS.slice();
    emit(granted, all);
  }

  return (
    <div className="flex flex-col gap-2">
      {baseRole === "SECRETARY" ? (
        <p className="rounded-xl bg-accent-mist/60 px-3 py-2 text-[12.5px] text-accent-strong">La ficha clínica solo la pueden tener los profesionales de salud (Ley 20.584).</p>
      ) : null}
      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="w-full min-w-[640px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-wide text-ink-3">
              <th className="px-4 py-2.5 font-semibold">Módulo</th>
              <th className="px-2 py-2.5 text-center font-semibold">{ACTION_LABEL.view}</th>
              {SUB_ACTIONS.map((a) => (
                <th key={a} className="px-2 py-2.5 text-center font-semibold">{ACTION_LABEL[a]}</th>
              ))}
              <th className="px-2 py-2.5 text-center font-semibold">Todo</th>
            </tr>
          </thead>
          <tbody>
            {USER_PERMISSIONS.map((p) => {
              const on = granted.has(p.key);
              const acts = effective(value, p.key);
              const locked = disabled || (p.key === "CLINICAL_VISITS" && baseRole === "SECRETARY");
              return (
                <tr key={p.key} className="border-b border-line last:border-0">
                  <td className="px-4 py-2.5">
                    <span className={cn("block font-semibold", on ? "text-ink" : "text-ink-3")}>{p.label}</span>
                    <span className="block text-[12px] text-ink-3">{PERMISSION_HELP[p.key]}</span>
                  </td>
                  <td className="px-2 py-2.5 text-center">
                    <input type="checkbox" aria-label={`Ver ${p.label}`} checked={on} disabled={locked} onChange={() => toggleView(p.key)} className="h-4 w-4 accent-[var(--accent,#0f766e)]" />
                  </td>
                  {SUB_ACTIONS.map((a) => (
                    <td key={a} className="px-2 py-2.5 text-center">
                      <input
                        type="checkbox"
                        aria-label={`${ACTION_LABEL[a]} en ${p.label}`}
                        checked={on && acts.includes(a)}
                        disabled={locked || !on}
                        onChange={() => toggleAction(p.key, a)}
                        className="h-4 w-4 accent-[var(--accent,#0f766e)] disabled:opacity-30"
                      />
                    </td>
                  ))}
                  <td className="px-2 py-2.5 text-center">
                    <button type="button" disabled={locked || !on} onClick={() => toggleRow(p.key)} className="h-7 rounded-full px-2.5 text-[12px] font-semibold text-accent-strong hover:bg-accent-mist disabled:opacity-30">
                      {SUB_ACTIONS.every((a) => acts.includes(a)) ? "Quitar" : "Todo"}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
