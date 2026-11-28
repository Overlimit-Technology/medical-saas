"use client";

import type { ComponentType } from "react";
import { CalendarDays, Gauge, Hourglass, ListChecks, MessagesSquare, Wallet, type LucideIcon } from "lucide-react";
import type { WidgetKey } from "@/lib/reception/widgets";
import KpisWidget from "./KpisWidget";
import AgendaWidget from "./AgendaWidget";
import WaitingWidget from "./WaitingWidget";
import TasksWidget from "./TasksWidget";
import CashWidget from "./CashWidget";
import ChatsWidget from "./ChatsWidget";

/**
 * Componente e ícono de cada widget. Para sumar uno nuevo: definirlo en
 * src/lib/reception/widgets.ts y registrarlo aquí.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const WIDGET_VIEW: Record<WidgetKey, { icon: LucideIcon; Component: ComponentType<{ options: any }>; href?: string }> = {
  kpis: { icon: Gauge, Component: KpisWidget },
  agenda: { icon: CalendarDays, Component: AgendaWidget, href: "/agenda" },
  waiting: { icon: Hourglass, Component: WaitingWidget },
  tasks: { icon: ListChecks, Component: TasksWidget, href: "/tareas" },
  cash: { icon: Wallet, Component: CashWidget, href: "/caja" },
  chats: { icon: MessagesSquare, Component: ChatsWidget, href: "/crm/conversaciones" },
};
