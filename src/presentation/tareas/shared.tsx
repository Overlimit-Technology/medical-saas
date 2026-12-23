"use client";

import {
  BadgeCheck,
  CalendarCheck,
  Circle,
  FilePen,
  MessageSquare,
  Phone,
  Repeat,
  Signature,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { TaskDTO } from "@/server/tareas/TareasService";
import type { TaskTypeKey } from "@/lib/tasks/catalog";
import { chileDay } from "@/lib/tasks/dates";

export type Task = TaskDTO;
export type TeamMember = { id: string; name: string; role: string };
export type TareasData = { tasks: Task[]; hours: { open: string; close: string }; team: TeamMember[]; can: { rules: boolean; batch: boolean } };

export const TYPE_ICON: Record<TaskTypeKey, LucideIcon> = {
  CALL: Phone,
  MESSAGE: MessageSquare,
  CHARGE: Wallet,
  CONFIRM: CalendarCheck,
  RECORD: FilePen,
  SIGNATURE: Signature,
  APPROVAL: BadgeCheck,
  FOLLOW_UP: Repeat,
  OTHER: Circle,
};

export const ROLE_LABEL: Record<string, string> = { SECRETARY: "Recepción", DOCTOR: "Profesionales", ADMIN: "Administración" };

const timeFmt = new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" });
const dayFmt = new Intl.DateTimeFormat("es-CL", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Santiago" });

/** "Hoy 10:30", "Mañana", "vie 14 nov", "Ayer". */
export function dueLabel(t: Pick<Task, "dueAt" | "dueHasTime">, now: Date) {
  if (!t.dueAt) return "";
  const d = new Date(t.dueAt);
  const today = chileDay(now);
  const day = chileDay(d);
  const tomorrow = chileDay(new Date(now.getTime() + 86400000));
  const yesterday = chileDay(new Date(now.getTime() - 86400000));
  const base = day === today ? "Hoy" : day === tomorrow ? "Mañana" : day === yesterday ? "Ayer" : dayFmt.format(d);
  return t.dueHasTime ? `${base} ${timeFmt.format(d)}` : base;
}

export const timeOf = (iso: string) => timeFmt.format(new Date(iso));

export function assigneeLabel(t: Pick<Task, "assignedToName" | "assignedRole">) {
  if (t.assignedToName) return t.assignedToName;
  if (t.assignedRole) return ROLE_LABEL[t.assignedRole] ?? t.assignedRole;
  return "Equipo";
}

export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.json !== undefined ? { "Content-Type": "application/json" } : init?.headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    cache: "no-store",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo completar. Prueba de nuevo.");
  return data as T;
}
