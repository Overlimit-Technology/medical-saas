"use client";

import Link from "next/link";
import { LockKeyhole, MonitorSmartphone } from "lucide-react";
import { useConfirm } from "@/presentation/common/dialogs";
import { Choice, SettingPage, SettingWait, ToggleCard, useSetting, withCurrent } from "../kit";

const IDLE = [2, 5, 10, 15, 30].map((m) => ({ value: m, label: `${m} minutos` }));
const HOURS = [4, 8, 12].map((h) => ({ value: h, label: `${h} horas` }));

/** Equipo y seguridad › Seguridad para entrar: computador compartido y código al ingresar. */
export default function SecuritySettings() {
  const confirm = useConfirm();
  const shared = useSetting("/api/clinic-settings/shared-sessions", (j) => ({ enabled: Boolean(j.enabled), idleMinutes: Number(j.idleMinutes), maxHours: Number(j.maxHours) }), { reply: true });
  const code = useSetting("/api/clinic-settings/two-factor", (j) => ({ require2faForAdmins: Boolean(j.require2faForAdmins), admins: Number(j.admins ?? 0), adminsWithout2fa: Number(j.adminsWithout2fa ?? 0) }), { reply: true });
  const s = shared.value;
  const c = code.value;
  const state = shared.state === "saving" || code.state === "saving" ? "saving" : shared.state === "saved" || code.state === "saved" ? "saved" : "idle";

  async function toggleShared(enabled: boolean) {
    const ok = await confirm(
      enabled
        ? { title: "¿Permitir computadores compartidos?", message: "Varias personas podrán cambiarse rápido en un mismo computador. Si lo dejan abierto y solo, alguien podría ver fichas: por eso se bloquea solo a los pocos minutos.", confirmLabel: "Permitir" }
        : { title: "¿Dejar de permitirlo?", message: "En los computadores compartidos cada persona tendrá que cerrar sesión y volver a entrar.", confirmLabel: "Dejar de permitirlo", tone: "danger" },
    );
    if (ok) void shared.save({ enabled });
  }
  async function toggleCode(require2faForAdmins: boolean) {
    const ok = await confirm(
      require2faForAdmins
        ? { title: "¿Pedir el código a quienes administran?", message: "Desde la próxima vez que entren. Quien no lo tenga listo lo configura en ese momento con su celular; toma unos 2 minutos.", confirmLabel: "Pedir el código" }
        : { title: "¿Dejar de pedir el código?", message: "Las cuentas de administración podrán entrar solo con su contraseña. Es menos seguro: esas cuentas ven todo.", confirmLabel: "Dejar de pedirlo", tone: "danger" },
    );
    if (ok) void code.save({ require2faForAdmins });
  }

  return (
    <SettingPage id="access" state={state}>
      {!s || !c ? (
        <SettingWait error={shared.error ?? code.error} onRetry={() => { void shared.load(); void code.load(); }} />
      ) : (
        <>
          <ToggleCard icon={LockKeyhole} title="Pedir un código a quienes administran" hint="Además de la contraseña, un número de 6 cifras que da una app en su celular. Si alguien roba la contraseña, igual no entra." checked={c.require2faForAdmins} onChange={(v) => void toggleCode(v)}>
            <p className="text-[14.5px] text-ink-2">
              {c.adminsWithout2fa === 0 ? "Todas las personas que administran ya lo tienen listo." : c.adminsWithout2fa === 1 ? "A 1 persona le falta configurarlo: se lo pedirá la próxima vez que entre." : `A ${c.adminsWithout2fa} personas les falta configurarlo: se los pedirá la próxima vez que entren.`}{" "}
              El tuyo está en <Link href="/mi-cuenta?tab=seguridad" className="font-semibold text-accent-strong hover:underline">Mi cuenta › Seguridad</Link>.
            </p>
          </ToggleCard>

          <ToggleCard icon={MonitorSmartphone} title="Varias personas en un mismo computador" hint="Para recepción o la sala kine: cada quien entra con lo suyo sin cerrar la sesión de los demás." checked={s.enabled} onChange={(v) => void toggleShared(v)}>
            <Choice label="Si nadie lo usa, se bloquea a los" value={s.idleMinutes} options={withCurrent(IDLE, s.idleMinutes, (m) => `${m} minutos`)} onChange={(idleMinutes) => void shared.save({ idleMinutes })} />
            <Choice label="Vuelve a pedir la contraseña cada" value={s.maxHours} options={withCurrent(HOURS, s.maxHours, (h) => (h === 1 ? "1 hora" : `${h} horas`))} onChange={(maxHours) => void shared.save({ maxHours })} />
            <p className="text-[14.5px] text-ink-2">Falta un paso en cada computador que vayan a compartir: abrir el menú de la izquierda y tocar «Compartir este equipo».</p>
          </ToggleCard>
        </>
      )}
    </SettingPage>
  );
}
