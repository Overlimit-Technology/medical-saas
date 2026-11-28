"use client";

import { useMemo } from "react";
import type { LucideIcon } from "lucide-react";
import { crmSectionsFor, type ModuleKey } from "@/lib/navigation";
import { iconFor } from "@/presentation/shell/icons";
import { useShellContext } from "@/presentation/shell/useShell";

export type CrmEntry = ReturnType<typeof crmSectionsFor>[number] & { Icon: LucideIcon; count: number };

/**
 * Secciones del CRM que la persona ve (las mismas de su menú del CRM), con su ícono y su contador.
 * Lee el armazón compartido del layout: no vuelve a pedir el perfil ni los contadores.
 * `has` también responde por módulos de la Clínica (p. ej. "pacientes"), para saber qué cifras mostrar.
 */
export function useCrmModules() {
  const shell = useShellContext();
  const ctx = shell?.ctx ?? null;
  const counters = shell?.summary?.counters;

  const sections: CrmEntry[] = useMemo(() => {
    if (!ctx) return [];
    return crmSectionsFor(ctx).map((m) => ({ ...m, Icon: iconFor(m.icon), count: m.counter ? counters?.[m.counter] ?? 0 : 0 }));
  }, [ctx, counters]);

  const modules = shell?.modules;
  const has = useMemo(() => {
    const keys = new Set((modules ?? []).map((m) => m.key));
    return (key: ModuleKey) => keys.has(key);
  }, [modules]);

  return {
    shell,
    ready: ctx !== null,
    sections,
    has,
    clinicName: shell?.activeClinic?.name ?? null,
  };
}
