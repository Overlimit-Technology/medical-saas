import type { UserPermission } from "@/lib/permissions";

export type PlatformRole = "SUPER_ADMIN" | "ADMIN" | "DOCTOR" | "SECRETARY";

export const ROLE_LABELS: Record<PlatformRole, string> = {
  SUPER_ADMIN: "Super Admin",
  ADMIN: "Administrador de clínica",
  DOCTOR: "Profesional de salud",
  SECRETARY: "Secretaria",
};

export const ROLE_DESCRIPTIONS: Record<PlatformRole, string> = {
  SUPER_ADMIN: "Acceso total a la plataforma",
  ADMIN: "Gestión operativa de una clínica",
  DOCTOR: "Agenda, pacientes y atención clínica",
  SECRETARY: "Agenda, pacientes y recepción",
};

export const PLATFORM_MODULES: Array<{
  key: UserPermission;
  slug: string;
  label: string;
  description: string;
  category: "core" | "growth" | "ops";
}> = [
  {
    key: "AGENDA",
    slug: "agenda",
    label: "Agenda",
    description: "Citas, horarios y estados de atención",
    category: "core",
  },
  {
    key: "PATIENTS",
    slug: "pacientes",
    label: "Pacientes",
    description: "Historial y ficha administrativa",
    category: "core",
  },
  {
    key: "CLINICAL_VISITS",
    slug: "citas-clinicas",
    label: "Atención clínica",
    description: "Atención, evoluciones y registros clínicos",
    category: "core",
  },
  {
    key: "LEADS",
    slug: "crm",
    label: "Interesados",
    description: "Embudo comercial y seguimiento de interesados",
    category: "growth",
  },
  {
    key: "CHAT",
    slug: "chat",
    label: "Chat del equipo",
    description: "Comunicación interna del equipo",
    category: "ops",
  },
  {
    key: "CHAT_META",
    slug: "meta",
    label: "Meta Chat",
    description: "Conversaciones desde canales Meta",
    category: "growth",
  },
  {
    key: "USERS",
    slug: "usuarios",
    label: "Usuarios",
    description: "Administración de perfiles y permisos",
    category: "ops",
  },
  {
    key: "TREATMENTS",
    slug: "tratamientos",
    label: "Tratamientos",
    description: "Catálogo de prestaciones y precios",
    category: "ops",
  },
  {
    key: "BOXES",
    slug: "boxes",
    label: "Boxes",
    description: "Salas, boxes y disponibilidad",
    category: "ops",
  },
  {
    key: "SEGUIMIENTO",
    slug: "seguimiento",
    label: "Seguimiento",
    description: "Control posterior a la atención",
    category: "growth",
  },
  {
    key: "CAJA",
    slug: "caja",
    label: "Caja",
    description: "Cobros, pagos y cierre del día",
    category: "core",
  },
  {
    key: "LIQUIDACIONES",
    slug: "liquidaciones",
    label: "Liquidaciones",
    description: "Pagos a profesionales y boletas",
    category: "ops",
  },
  {
    key: "REPORTES",
    slug: "reportes",
    label: "Reportes",
    description: "Indicadores de la sede contra el período anterior",
    category: "ops",
  },
  {
    key: "TAREAS",
    slug: "tareas",
    label: "Tareas",
    description: "Pendientes del equipo, manuales y automáticas",
    category: "ops",
  },
  {
    key: "INVENTARIO",
    slug: "inventario",
    label: "Inventario",
    description: "Stock de insumos, bodegas y vencimientos",
    category: "ops",
  },
  {
    key: "REEMPLAZOS",
    slug: "reemplazos",
    label: "Autorizar reemplazos",
    description: "Aprobar que otra persona atienda en la sala de kinesiología",
    category: "ops",
  },
  {
    key: "CAMPANAS",
    slug: "campanas",
    label: "Campañas y automatizaciones",
    description: "Crear y enviar campañas, formularios y mensajes automáticos",
    category: "ops",
  },
];

export const MODULE_COLORS: Record<UserPermission, string> = {
  AGENDA: "bg-cyan-50 text-cyan-700 ring-cyan-100",
  CLINICAL_VISITS: "bg-violet-50 text-violet-700 ring-violet-100",
  CHAT: "bg-sky-50 text-sky-700 ring-sky-100",
  CHAT_META: "bg-emerald-50 text-emerald-700 ring-emerald-100",
  LEADS: "bg-amber-50 text-amber-700 ring-amber-100",
  PATIENTS: "bg-teal-50 text-teal-700 ring-teal-100",
  USERS: "bg-slate-100 text-slate-700 ring-slate-200",
  TREATMENTS: "bg-rose-50 text-rose-700 ring-rose-100",
  BOXES: "bg-indigo-50 text-indigo-700 ring-indigo-100",
  SEGUIMIENTO: "bg-lime-50 text-lime-700 ring-lime-100",
  CAJA: "bg-emerald-50 text-emerald-700 ring-emerald-100",
  LIQUIDACIONES: "bg-amber-50 text-amber-700 ring-amber-100",
  REPORTES: "bg-sky-50 text-sky-700 ring-sky-100",
  TAREAS: "bg-cyan-50 text-cyan-700 ring-cyan-100",
  INVENTARIO: "bg-orange-50 text-orange-700 ring-orange-100",
  REEMPLAZOS: "bg-violet-50 text-violet-700 ring-violet-100",
  CAMPANAS: "bg-rose-50 text-rose-700 ring-rose-100",
};

export const MODULE_ACCENTS: Record<UserPermission, string> = {
  AGENDA: "bg-cyan-500",
  CLINICAL_VISITS: "bg-violet-500",
  CHAT: "bg-sky-500",
  CHAT_META: "bg-emerald-500",
  LEADS: "bg-amber-500",
  PATIENTS: "bg-teal-500",
  USERS: "bg-slate-500",
  TREATMENTS: "bg-rose-500",
  BOXES: "bg-indigo-500",
  SEGUIMIENTO: "bg-lime-500",
  CAJA: "bg-emerald-500",
  LIQUIDACIONES: "bg-amber-500",
  REPORTES: "bg-sky-500",
  TAREAS: "bg-cyan-500",
  INVENTARIO: "bg-orange-500",
  REEMPLAZOS: "bg-violet-500",
  CAMPANAS: "bg-rose-500",
};

export function moduleLabel(key: string) {
  return PLATFORM_MODULES.find((item) => item.key === key)?.label ?? key;
}
