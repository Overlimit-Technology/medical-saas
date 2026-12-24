"use client";

import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { useConfirm } from "@/presentation/common/dialogs";
import { Choice, CopyLink, SettingCard, SettingPage, SettingWait, ToggleCard, useSetting, withCurrent } from "../kit";

const MINUTES = [15, 20, 30, 45, 60].map((m) => ({ value: m, label: m === 60 ? "1 hora" : `${m} minutos` }));

/** Agenda y reservas › Reserva por internet: el enlace para tomar hora. */
export default function BookingSettings() {
  const confirm = useConfirm();
  const { value: s, error, state, load, save } = useSetting("/api/clinic-settings/booking", (j) => ({ enabled: Boolean(j.enabled), slotMinutes: Number(j.slotMinutes ?? 30), url: (j.url as string | null) ?? null }), { reply: true });

  async function change() {
    if (await confirm({ title: "¿Cambiar el enlace?", message: "El enlace de ahora deja de funcionar. Tendrás que poner el nuevo donde lo tengas publicado: Instagram, Google, tu página web.", confirmLabel: "Cambiar enlace", tone: "danger" })) void save({}, { regenerateKey: true });
  }

  return (
    <SettingPage id="booking" state={state}>
      {!s ? (
        <SettingWait error={error} onRetry={load} />
      ) : (
        <>
          <ToggleCard icon={CalendarDays} title="Recibir reservas por internet" hint="Tus pacientes eligen con quién, qué día y a qué hora. La reserva llega sola a la agenda y recepción recibe un aviso." checked={s.enabled} onChange={(enabled) => void save({ enabled })}>
            {s.url ? (
              <div className="flex flex-col gap-2">
                <p className="text-[15px] font-semibold text-ink">Este es tu enlace</p>
                <CopyLink url={s.url} message="Toma tu hora aquí:" />
                <p className="text-[14px] text-ink-2">Ponlo en tu Instagram, en Google y en tu página web.</p>
              </div>
            ) : null}
          </ToggleCard>
          {s.enabled ? (
            <SettingCard title="Las horas que se ofrecen">
              <Choice label="¿Cada cuánto parte una hora?" value={s.slotMinutes} options={withCurrent(MINUTES, s.slotMinutes, (m) => `${m} minutos`)} onChange={(slotMinutes) => void save({ slotMinutes })} />
              <p className="text-[14.5px] text-ink-2">
                Solo se ofrecen horas dentro de tus <Link href="/configuracion/horario" className="font-semibold text-accent-strong hover:underline">días y horario</Link>. Hasta cuándo pueden cancelar se decide en <Link href="/configuracion/cancelaciones" className="font-semibold text-accent-strong hover:underline">Cancelaciones y sobrecupos</Link>.
              </p>
              <button type="button" onClick={() => void change()} className="self-start text-[14px] font-medium text-ink-2 underline underline-offset-2 hover:text-ink">Cambiar el enlace por uno nuevo</button>
            </SettingCard>
          ) : null}
        </>
      )}
    </SettingPage>
  );
}
