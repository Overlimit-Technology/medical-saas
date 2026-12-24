"use client";

import { useEffect, useState } from "react";
import { Bell, CalendarDays, Coins, Receipt, UserCircle } from "lucide-react";
import type { AccessContext } from "@/lib/navigation";
import { sharedSettings } from "@/lib/settings/access";
import { ELSEWHERE, SETTINGS } from "@/lib/settings/catalog";
import { useShellContext } from "@/presentation/shell/useShell";
import { ErrorState } from "@/presentation/ui";
import { Loading, PageHead, View } from "@/presentation/ui/zs";
import SettingsHub, { type SettingItem } from "./SettingsHub";
import SetupGuide from "./SetupGuide";
import { settingIcon } from "./settingIcons";

/** Configuración: una sola para toda la app (clínica y CRM). El mapa de ajustes está en `src/lib/settings/catalog.ts`. */
export default function Settings() {
  const shell = useShellContext();
  const ctx = shell?.ctx;
  if (!ctx) return shell?.profileError ? <ErrorState title="No pudimos abrir Configuración" description="Revisa tu conexión e intenta de nuevo." onRetry={() => void shell.retryProfile()} /> : <Loading shape="cards" />;
  return ctx.role === "ADMIN" || ctx.isSuperAdmin ? <AdminSettings /> : <StaffSettings ctx={ctx} />;
}

const PERSONAL: SettingItem[] = [
  { id: "me", group: "Mi cuenta", title: "Mis datos y foto", description: "Nombre, correo, teléfono y contraseña.", href: "/mi-cuenta", icon: UserCircle, keywords: "perfil nombre foto contraseña clave correo cuenta" },
  { id: "my-vacations", group: "Mi cuenta", title: "Mis vacaciones", description: "Pide días y revisa cuántos te quedan.", href: "/mi-cuenta?tab=vacaciones", icon: CalendarDays, keywords: "vacaciones dias libres ausencia permiso" },
];

const DOCTOR_ONLY: SettingItem[] = [
  { id: "boleta", group: "Mi cuenta", title: "Mi boleta de honorarios", description: "Datos para emitir tu boleta del mes.", href: "/mi-cuenta?tab=boleta", icon: Receipt, keywords: "boleta sii honorarios" },
  { id: "my-payouts", group: "Mi cuenta", title: "Mis liquidaciones", description: "Lo que te corresponde cada mes.", href: "/mi-cuenta?tab=liquidaciones", icon: Coins, keywords: "pagos sueldo liquidacion" },
];

type Summary = {
  boxes: number;
  treatments: number;
  team: number;
  agreements: number;
  /** «lunes a sábado» */
  openDays: string;
  planName: string | null;
  vacationsPending: number;
  bookingEnabled: boolean;
  incidentsEnabled: boolean;
  overbookingEnabled: boolean;
  overbookingMaxPerDay: number;
  portalEnabled: boolean;
  sharedSessionsEnabled: boolean;
  clinicalAiEnabled: boolean;
  massMessagingEnabled: boolean;
  brandColor: string | null;
  hasLogo: boolean;
  setup: { whatsappConnected: boolean };
};

/** Estado corto de cada ajuste (cuántos hay, qué está encendido). null mientras carga. */
function useSettingsSummary() {
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/settings/summary", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive) setSummary(d?.summary ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return summary;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const onOff = (on: boolean | undefined, yes: string, no: string): SettingItem["status"] =>
  on === undefined ? null : on ? { label: yes, tone: "on" } : { label: no, tone: "off" };

/** Estado visible de cada ajuste, para saber cómo está sin tener que abrirlo. */
function statusOf(id: string, s: Summary | null): SettingItem["status"] {
  if (!s) return null;
  switch (id) {
    case "clinic": return s.hasLogo ? null : { label: "Sin logo", tone: "info" };
    case "boxes": return { label: plural(s.boxes, "box", "boxes"), tone: "info" };
    case "treatments": return { label: plural(s.treatments, "tratamiento", "tratamientos"), tone: "info" };
    case "hours": return s.openDays ? { label: s.openDays[0].toUpperCase() + s.openDays.slice(1), tone: "info" } : null;
    case "agreements": return s.agreements ? { label: plural(s.agreements, "convenio", "convenios"), tone: "info" } : null;
    case "plan": return s.planName ? { label: s.planName, tone: "info" } : null;
    case "users": return { label: plural(s.team, "persona", "personas"), tone: "info" };
    case "changes": return s.overbookingEnabled ? { label: `Hasta ${s.overbookingMaxPerDay} extra al día`, tone: "info" } : { label: "Sin sobrecupos", tone: "off" };
    case "incidents": return onOff(s.incidentsEnabled, "Encendido", "Apagado");
    case "booking": return onOff(s.bookingEnabled, "Encendida", "Apagada");
    case "portal": return onOff(s.portalEnabled, "Encendido", "Apagado");
    case "clinical-ai": return onOff(s.clinicalAiEnabled, "Encendida", "Apagada");
    case "connections": return onOff(s.setup.whatsappConnected, "WhatsApp conectado", "Falta conectar");
    case "promotions": return onOff(s.massMessagingEnabled, "Encendidas", "Apagadas");
    case "team-vacations": return s.vacationsPending > 0 ? { label: `${plural(s.vacationsPending, "solicitud", "solicitudes")} por aprobar`, tone: "warn" } : null;
    default: return null;
  }
}

function AdminSettings() {
  const s = useSettingsSummary();
  const items: SettingItem[] = [
    ...SETTINGS.map((d) => ({ ...d, icon: settingIcon(d.icon), status: statusOf(d.id, s), swatch: d.id === "clinic" && s ? (s.brandColor ?? "#50c9d5") : null })),
    ...ELSEWHERE.map(({ where, ...d }) => ({ ...d, group: where, icon: settingIcon(d.icon), status: statusOf(d.id, s), searchOnly: true })),
  ];
  return (
    <View label="Configuración">
      <PageHead tag="Configuración" title="¿Qué quieres" accent="cambiar?" lead="Búscalo o elígelo. A la derecha ves cómo está hoy." />
      <SettingsHub items={items} placeholder="Buscar: logo, WhatsApp, precios, permisos…" />
      {/* Al final: llega después que la lista y arriba la empujaría justo al hacer clic. */}
      <SetupGuide />
    </View>
  );
}

/** Quien no administra: lo suyo, y de la clínica solo lo que su cargo le deja cambiar. */
function StaffSettings({ ctx }: { ctx: AccessContext }) {
  const shared = sharedSettings(ctx);
  const items: SettingItem[] = [
    ...PERSONAL,
    ...(ctx.role === "DOCTOR" ? DOCTOR_ONLY : []),
    { id: "notifications", group: "Mi cuenta", title: "Notificaciones", description: "Avisos de citas, llegadas y mensajes.", href: "/notificaciones", icon: Bell, keywords: "avisos alertas" },
    ...shared.settings.map((d) => ({ ...d, group: "La clínica", icon: settingIcon(d.icon) })),
    ...shared.elsewhere.map(({ where, ...d }) => ({ ...d, group: where, icon: settingIcon(d.icon), searchOnly: true })),
  ];

  return (
    <View label="Configuración">
      <PageHead tag="Configuración" title="Tus" accent="ajustes" lead={shared.settings.length ? "Lo tuyo, y lo que puedes cambiar en la clínica." : "Lo tuyo, en un solo lugar."} />
      <SettingsHub items={items} />
    </View>
  );
}
