"use client";

import { useEffect, useState } from "react";
import { canPerform, type PermissionAction, type UserPermission } from "@/lib/permissions";

type Access = { role: string; isSuperAdmin: boolean; permissions: string[]; actions: unknown };

/** Una sola lectura por carga de página: /api/me/access. Mientras carga, nada se muestra (lado seguro). */
let cached: Promise<Access | null> | null = null;
function loadAccess() {
  if (!cached) {
    cached = fetch("/api/me/access", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { ok?: boolean; access?: Access } | null) => (j?.ok && j.access ? j.access : null))
      .catch(() => null);
  }
  return cached;
}

/**
 * Hook de permisos para la interfaz: `can("LEADS", "delete")` decide si se muestra un botón.
 * La API vuelve a revisar lo mismo en el backend; esto solo evita ofrecer lo que no se puede hacer.
 */
export function useCan() {
  const [access, setAccess] = useState<Access | null>(null);
  useEffect(() => {
    let alive = true;
    void loadAccess().then((a) => {
      if (alive) setAccess(a);
    });
    return () => {
      alive = false;
    };
  }, []);
  return (permission: UserPermission, action: PermissionAction) => (access ? canPerform(access, permission, action) : false);
}
