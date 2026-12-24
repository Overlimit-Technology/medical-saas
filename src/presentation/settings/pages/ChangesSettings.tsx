"use client";

import { CalendarPlus } from "lucide-react";
import { Choice, SettingCard, SettingPage, SettingWait, ToggleCard, ToggleRow, useSetting, withCurrent } from "../kit";

type Rules = { cancelHours: number; rescheduleHours: number; otherProfessional: boolean };
const HOURS = [
  { value: 0, label: "Hasta último minuto" },
  { value: 2, label: "2 horas antes" },
  { value: 4, label: "4 horas antes" },
  { value: 12, label: "12 horas antes" },
  { value: 24, label: "1 día antes" },
  { value: 48, label: "2 días antes" },
];
const hoursLabel = (h: number) => `${h} ${h === 1 ? "hora" : "horas"} antes`;
const PER_DAY = [1, 2, 3, 5, 10].map((n) => ({ value: n, label: String(n) }));

/** Agenda y reservas › Cancelaciones y sobrecupos: qué puede hacer el paciente solo y cuántas citas extra caben. */
export default function ChangesSettings() {
  const rules = useSetting("/api/messaging/settings", (j) => j.selfService as Rules, { method: "POST" });
  const extra = useSetting("/api/clinic-settings/overbooking", (j) => ({ enabled: Boolean(j.enabled), maxPerDay: Number(j.maxPerDay) }), { reply: true });
  const r = rules.value;
  const o = extra.value;
  const setRule = (patch: Partial<Rules>) => void rules.save(patch, { action: "selfService", ...r, ...patch });
  const error = rules.error ?? extra.error;
  const state = rules.state === "saving" || extra.state === "saving" ? "saving" : rules.state === "saved" || extra.state === "saved" ? "saved" : "idle";

  return (
    <SettingPage id="changes" state={state}>
      {!r || !o ? (
        <SettingWait error={error} onRetry={() => { void rules.load(); void extra.load(); }} />
      ) : (
        <>
          <SettingCard title="Lo que el paciente puede hacer solo" hint="Desde el enlace que le llega con su cita. Pasado el plazo, le pide llamar a la clínica.">
            <Choice label="¿Hasta cuándo puede cancelar su hora?" value={r.cancelHours} options={withCurrent(HOURS, r.cancelHours, hoursLabel)} onChange={(cancelHours) => setRule({ cancelHours })} />
            <Choice label="¿Hasta cuándo puede cambiarla por otra?" value={r.rescheduleHours} options={withCurrent(HOURS, r.rescheduleHours, hoursLabel)} onChange={(rescheduleHours) => setRule({ rescheduleHours })} />
            <ToggleRow title="Al cambiarla, puede elegir otro profesional" hint={r.otherProfessional ? "Ve las horas de todo el equipo." : "Solo ve las horas de quien lo iba a atender."} checked={r.otherProfessional} onChange={(otherProfessional) => setRule({ otherProfessional })} />
          </SettingCard>

          <ToggleCard icon={CalendarPlus} title="Dar sobrecupos" hint="Agendar a alguien más en una hora que ya está tomada. Queda marcado en la agenda y se le avisa al profesional." checked={o.enabled} onChange={(enabled) => void extra.save({ enabled })}>
            <Choice label="¿Cuántos al día, por profesional?" value={o.maxPerDay} options={[...withCurrent(PER_DAY, o.maxPerDay || 1, String), { value: 0, label: "Los que sean" }]} onChange={(maxPerDay) => void extra.save({ maxPerDay })} />
          </ToggleCard>
        </>
      )}
    </SettingPage>
  );
}
