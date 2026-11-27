import {
  BarChart3,
  Calculator,
  CalendarDays,
  CalendarHeart,
  Dumbbell,
  Home,
  ListChecks,
  MessageSquareText,
  MessagesSquare,
  Mic,
  Receipt,
  Settings,
  Stethoscope,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/** Íconos de los módulos de src/lib/navigation.ts (allí van por nombre para poder usarse en el middleware). */
export const MODULE_ICONS: Record<string, LucideIcon> = {
  BarChart3,
  Calculator,
  CalendarDays,
  CalendarHeart,
  Dumbbell,
  Home,
  ListChecks,
  MessageSquareText,
  MessagesSquare,
  Mic,
  Receipt,
  Settings,
  Stethoscope,
  UserPlus,
  Users,
  UsersRound,
  Wallet,
};

export const iconFor = (name: string): LucideIcon => MODULE_ICONS[name] ?? Home;
