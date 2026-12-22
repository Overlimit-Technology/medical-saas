import { Activity, HandCoins, Home, Inbox, Landmark, TrendingUp, Zap, type LucideIcon } from "lucide-react";
import { SETTING_ICONS } from "@/presentation/settings/settingIcons";
import { MODULE_ICONS } from "./icons";

/** Íconos de todas las pantallas de `src/lib/destinations.ts` (allí van por nombre). */
export const SCREEN_ICONS: Record<string, LucideIcon> = { ...SETTING_ICONS, ...MODULE_ICONS, Activity, HandCoins, Inbox, Landmark, TrendingUp, Zap };
export const screenIcon = (name: string): LucideIcon => SCREEN_ICONS[name] ?? Home;
