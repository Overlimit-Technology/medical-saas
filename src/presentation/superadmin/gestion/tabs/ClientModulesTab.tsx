"use client";

import type { ModuleRowDto } from "@/server/super-admin/gestion/dto";
import { Badge, EmptyState } from "../../SuperAdminPrimitives";
import { ErrorBox, LoadingRows, Panel, useApiData } from "../GestionUi";

// Pestana Modulos (solo lectura en v1): estado derivado de los permisos reales de los usuarios y de las opciones de la sede.
export default function ClientModulesTab({ clinicId }: { clinicId: string }) {
  const { data, error, loading, reload } = useApiData<{ modules: ModuleRowDto[] }>(
    `/api/super-admin/clinics/${encodeURIComponent(clinicId)}/modules`
  );

  return (
    <Panel
      title="Módulos contratados"
      description="Solo lectura: el estado sale de los permisos de sus usuarios y de la configuración de la sede."
    >
      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : loading && !data ? (
        <LoadingRows label="Cargando módulos" />
      ) : !data || data.modules.length === 0 ? (
        <EmptyState title="Sin módulos para mostrar" />
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {data.modules.map((m) => (
            <li key={m.key} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2.5">
              <span className="min-w-0">
                <span className="block text-sm font-medium text-ink">{m.label}</span>
                <span className="block text-xs text-ink-2">{m.source}</span>
              </span>
              <Badge tone={m.state === "ACTIVO" ? "emerald" : "slate"}>{m.state === "ACTIVO" ? "Activo" : "Desactivado"}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
