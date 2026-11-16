"use client";

import { createContext, useContext } from "react";
import type { ReceptionAppointment, ReceptionPanelData, Stage } from "@/server/recepcion/RecepcionService";
import type { Tone } from "@/presentation/ui/zs";

export type PanelCtx = {
  data: ReceptionPanelData | null;
  status: "loading" | "error" | "ready";
  now: Date;
  reload: () => void;
  /** Ejecuta una acción sobre una cita y recarga; muestra el error si falla. */
  act: (id: string, action: ApptAction) => Promise<void>;
  busy: string | null;
  charge: (appointmentId: string) => void;
};

export type ApptAction = "confirm" | "arrive" | "unarrive" | "noshow" | "call" | "start" | "back";

export const ReceptionContext = createContext<PanelCtx | null>(null);
export function useReception() {
  const ctx = useContext(ReceptionContext);
  if (!ctx) throw new Error("useReception fuera del panel");
  return ctx;
}

export const STAGE: Record<Stage, { label: string; tone: Tone }> = {
  SCHEDULED: { label: "Por confirmar", tone: "warn" },
  CONFIRMED: { label: "Confirmada", tone: "ok" },
  WAITING: { label: "En sala de espera", tone: "info" },
  CALLED: { label: "Lo están llamando", tone: "warn" },
  IN_ATTENTION: { label: "En atención", tone: "ok" },
  COMPLETED: { label: "Atendida", tone: "off" },
  NO_SHOW: { label: "No asistió", tone: "err" },
  CANCELLED: { label: "Cancelada", tone: "off" },
};

const timeFmt = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });
export const hhmm = (iso: string) => timeFmt.format(new Date(iso));
export const minutesSince = (iso: string, now: Date) => Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60000));
export const waitLabel = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);
export const shortName = (a: ReceptionAppointment) => a.patientName;

/** Cuerpo con scroll propio: el widget mantiene su tamaño en la grilla. */
export function WidgetBody({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`sidebar-scrollbar min-h-0 flex-1 overflow-y-auto ${className}`}>{children}</div>;
}

export function WidgetEmpty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex h-full min-h-[96px] flex-col items-center justify-center gap-1 px-4 text-center">
      <b className="font-display text-[15px] font-bold text-slate-900">{title}</b>
      {children ? <p className="text-[13px] text-slate-500">{children}</p> : null}
    </div>
  );
}
