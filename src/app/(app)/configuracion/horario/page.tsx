import { Suspense } from "react";
import HoursSettings from "@/presentation/settings/hours/HoursSettings";

export const metadata = { title: "Días y horario · Zensya" };

/** Cuándo atiende la sede: días de la semana, horas, feriados y cierres. */
export default function HorarioPage() {
  return (
    <Suspense fallback={null}>
      <HoursSettings />
    </Suspense>
  );
}
