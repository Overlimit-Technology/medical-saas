"use client";

import { LIMITS, allowed, cleanLimits } from "@/lib/accessLimits";
import type { ActionMap, UserPermission } from "@/lib/permissions";
import { PERMISSION_HELP, type BaseRole } from "@/lib/profiles";
import { Multi } from "../kit";

export type Access = { permissions: string[]; actions: ActionMap | null };
type Item = readonly [UserPermission, string];

/** Todo lo que se puede permitir, dicho como lo haría la clínica y agrupado por tema. */
export const ACCESS_GROUPS: { title: string; items: Item[] }[] = [
  { title: "Con los pacientes", items: [["AGENDA", "Ver y manejar la agenda"], ["PATIENTS", "Ver y editar pacientes"], ["CLINICAL_VISITS", "Atender y escribir fichas"], ["SEGUIMIENTO", "Ver el avance de los tratamientos"], ["REEMPLAZOS", "Autorizar reemplazos"]] },
  { title: "Con la plata", items: [["CAJA", "Cobrar y cerrar la caja"], ["REPORTES", "Ver reportes"], ["LIQUIDACIONES", "Preparar el pago a profesionales"]] },
  { title: "Con mensajes y ventas", items: [["CHAT_META", "Responder WhatsApp y redes"], ["LEADS", "Seguir a los interesados"], ["CAMPANAS", "Enviar campañas y armar automatizaciones"]] },
  { title: "Con el equipo", items: [["TAREAS", "Tareas"], ["CHAT", "Chat del equipo"], ["USERS", "Ver al equipo y aprobar vacaciones"]] },
  { title: "Con la clínica", items: [["TREATMENTS", "Cambiar tratamientos y precios"], ["BOXES", "Cambiar los boxes"], ["INVENTARIO", "Manejar el inventario"]] },
];
const NAME = Object.fromEntries(ACCESS_GROUPS.flatMap((g) => g.items)) as Record<UserPermission, string>;

/** Las campañas están dentro del CRM: al darlas se da también el acceso a los interesados, y al quitar los interesados se van las dos. */
const withCrm = (before: string[], next: string[]) => {
  if (!next.includes("CAMPANAS") || next.includes("LEADS")) return next;
  return before.includes("LEADS") ? next.filter((p) => p !== "CAMPANAS") : [...next, "LEADS"];
};

/** Qué puede hacer un cargo o una persona: se toca lo que sí. Los límites finos quedan plegados. */
export function AccessEditor({ value, baseRole, onChange }: { value: Access; baseRole: BaseRole; onChange: (next: Access) => void }) {
  const set = (permissions: string[], actions: ActionMap | null = value.actions) => onChange({ permissions, actions: cleanLimits(permissions, actions) });
  const limited = (Object.keys(LIMITS) as UserPermission[]).filter((k) => value.permissions.includes(k));
  const count = Object.keys(cleanLimits(value.permissions, value.actions) ?? {}).length;
  return (
    <div className="flex flex-col gap-5">
      {ACCESS_GROUPS.map((g) => {
        const items = g.items.filter(([k]) => k !== "CLINICAL_VISITS" || baseRole === "DOCTOR");
        const keys = items.map(([k]) => k as string);
        return (
          <Multi
            key={g.title}
            label={g.title}
            hint={g.items.length !== items.length ? "Las fichas clínicas no aparecen porque, por ley, solo las ve quien atiende." : undefined}
            values={value.permissions.filter((p) => keys.includes(p))}
            options={items.map(([k, label]) => ({ value: k as string, label }))}
            onChange={(next) => set(withCrm(value.permissions, [...value.permissions.filter((p) => !keys.includes(p)), ...next]))}
          />
        );
      })}
      {limited.length ? (
        <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
          <summary className="cursor-pointer text-[14.5px] font-semibold text-accent-strong">Poner límites, por ejemplo que no pueda eliminar{count ? ` (${count})` : ""}</summary>
          <div className="mt-4 flex flex-col gap-5">
            {limited.map((k) => (
              <Multi
                key={k}
                label={LIMITS[k]!.title}
                values={allowed(value.actions, k)}
                options={LIMITS[k]!.actions.map(([a, label]) => ({ value: a, label }))}
                onChange={(next) => set(value.permissions, { ...(cleanLimits(value.permissions, value.actions) ?? {}), [k]: next })}
              />
            ))}
          </div>
        </details>
      ) : null}
      <details className="text-[14.5px]">
        <summary className="cursor-pointer font-semibold text-accent-strong">¿Qué significa cada una?</summary>
        <dl className="mt-3 flex flex-col gap-2.5 leading-relaxed">
          {ACCESS_GROUPS.flatMap((g) => g.items).filter(([k]) => k !== "CLINICAL_VISITS" || baseRole === "DOCTOR").map(([k]) => (
            <div key={k}><dt className="inline font-semibold text-ink">{NAME[k]}: </dt><dd className="inline text-ink-2">{PERMISSION_HELP[k]}</dd></div>
          ))}
        </dl>
      </details>
    </div>
  );
}
