"use client";

import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { refreshShell } from "@/presentation/shell/useShell";
import { SettingPage, SettingWait, ToggleCard, useSetting } from "../kit";

const USES = ["Que no se repita.", "Tener respaldo si llega un reclamo.", "La acreditación en salud, que lo pide."];

/** Atención y servicios › Registro de incidentes: qué es, y encender o apagar. */
export default function IncidentsSettings() {
  const { value, error, state, load, save } = useSetting("/api/clinic-settings/incidents", (j) => ({ enabled: Boolean(j.enabled) }));
  async function change(enabled: boolean) {
    if (await save({ enabled })) refreshShell();
  }
  return (
    <SettingPage id="incidents" state={state}>
      {!value ? (
        <SettingWait error={error} onRetry={load} />
      ) : (
        <ToggleCard icon={ShieldAlert} title="Usar el registro de incidentes" hint="Tu equipo anota cuando algo sale mal con un paciente: una caída, una quemadura, un remedio equivocado." checked={value.enabled} onChange={(v) => void change(v)} off={<Uses />}>
          <p className="zs-inset rounded-2xl px-4 py-3.5 text-[15px] leading-relaxed text-ink">
            Está en el menú, en Gestión, y cualquiera del equipo puede anotar. <Link href="/eventos-adversos" className="font-semibold text-accent-strong hover:underline">Abrir el registro</Link>
          </p>
        </ToggleCard>
      )}
    </SettingPage>
  );
}

function Uses() {
  return (
    <div className="zs-inset rounded-2xl px-4 py-3.5 text-[15px] leading-relaxed text-ink">
      <p className="font-semibold">¿Para qué sirve?</p>
      <ul className="mt-1.5 list-disc pl-5 text-ink-2">{USES.map((u) => <li key={u}>{u}</li>)}</ul>
      <p className="mt-2.5 text-ink-2">Si tu clínica no se acredita, puedes dejarlo apagado. Lo que ya esté anotado no se borra.</p>
    </div>
  );
}
