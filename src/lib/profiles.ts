import { normalizePermissions, type UserPermission } from "@/lib/permissions";
import { modulesFor } from "@/lib/navigation";

/**
 * Perfiles personalizados (sesión 8): de las respuestas del asistente salen el rol base, los permisos,
 * el Inicio y el menú. Funciones puras: las usan la API, la pantalla y los tests.
 */

export type HomeVariant = "recepcion" | "profesional" | "administracion" | "finanzas" | "comercial";
export type BaseRole = "SECRETARY" | "DOCTOR";

export const HOME_VARIANTS: Record<HomeVariant, { label: string; description: string }> = {
  recepcion: { label: "Recepción", description: "Agenda del día en carriles, citas por confirmar, caja y tareas." },
  profesional: { label: "Profesional", description: "Sus pacientes de hoy, próximo paciente, fichas sin cerrar y tareas." },
  administracion: { label: "Administración", description: "Ingresos, ocupación, salud de la sede, equipo y tareas." },
  finanzas: { label: "Finanzas", description: "Caja del día, cobros pendientes, ingresos del mes, liquidaciones y boletas." },
  comercial: { label: "Comercial", description: "Interesados nuevos y calientes, mensajes por responder y tareas." },
};

export const BASE_ROLE_LABEL: Record<BaseRole, string> = { SECRETARY: "Equipo administrativo", DOCTOR: "Profesional de salud" };

/** Para qué sirve cada permiso, en una frase (vista previa del asistente). */
export const PERMISSION_HELP: Record<UserPermission, string> = {
  AGENDA: "Ver la agenda, agendar, mover y confirmar citas.",
  CAJA: "Cobrar, registrar ingresos y egresos y cerrar la caja.",
  PATIENTS: "Ver y editar los datos de contacto de los pacientes (no la ficha clínica).",
  CLINICAL_VISITS: "Atender y escribir fichas clínicas. Solo para profesionales de salud que atienden.",
  TAREAS: "Ver y hacer las tareas suyas y del equipo.",
  CHAT_META: "Responder WhatsApp, Instagram y Messenger de pacientes.",
  LEADS: "Ver y mover a las personas interesadas que todavía no son pacientes.",
  CHAT: "Conversar con el equipo.",
  TREATMENTS: "Ver y editar tratamientos y precios.",
  BOXES: "Crear y editar los boxes.",
  USERS: "Ver al equipo y responder solicitudes de vacaciones.",
  LIQUIDACIONES: "Calcular, revisar y cerrar el pago mensual a los profesionales; boletas.",
  REPORTES: "Ver ingresos, ocupación e inasistencias de la sede.",
  SEGUIMIENTO: "Ver el avance y los pagos de los tratamientos de los pacientes.",
  INVENTARIO: "Ver y mover el stock de insumos y productos (entradas, salidas, conteos y traslados).",
  REEMPLAZOS: "Autorizar que otro profesional atienda a un paciente que no es suyo, y cambiar al profesional de una cita de kinesiología de hoy.",
  CAMPANAS: "Crear y enviar campañas, y armar formularios, enlaces y mensajes automáticos.",
};

/** Permisos que dan acceso a datos clínicos. */
export const CLINICAL_PERMISSIONS: UserPermission[] = ["CLINICAL_VISITS"];

export type WizardAnswers = {
  name: string;
  /** ¿Atiende pacientes en consulta? (profesional de salud) */
  atiende: boolean;
  /** ¿Necesita ver información clínica? */
  clinica: boolean;
  /** ¿Habla con pacientes? */
  pacientes: "no" | "recepcion" | "redes" | "ambas";
  /** ¿Maneja dinero? */
  dinero: "no" | "caja" | "finanzas";
  /** ¿Administra al equipo? */
  equipo: boolean;
};

export type Proposal = {
  baseRole: BaseRole;
  permissions: UserPermission[];
  homeVariant: HomeVariant;
  hiddenModules: string[];
  /** Avisos en lenguaje simple (acceso clínico, mínimo legal). */
  notices: { tone: "info" | "warning"; text: string }[];
};

export const CLINICAL_DENIED_NOTICE =
  "La ley (20.584) solo deja ver fichas clínicas a los profesionales de salud que atienden al paciente. Como este cargo no atiende, no verá fichas; sí verá los datos de los pacientes, sus citas y el avance de sus tratamientos.";
export const CLINICAL_GRANTED_NOTICE =
  "Verá las fichas clínicas de los pacientes que atiende. Cada vez que abra una ficha queda registrado (Ley 20.584).";

export function proposeProfile(a: WizardAnswers, extra: UserPermission[] = []): Proposal {
  const perms = new Set<UserPermission>(["TAREAS", "CHAT"]);
  const notices: Proposal["notices"] = [];
  let baseRole: BaseRole = "SECRETARY";
  let home: HomeVariant = "recepcion";

  if (a.atiende) {
    baseRole = "DOCTOR";
    ["AGENDA", "CLINICAL_VISITS", "TREATMENTS"].forEach((p) => perms.add(p as UserPermission));
    home = "profesional";
    notices.push({ tone: "info", text: CLINICAL_GRANTED_NOTICE });
  } else if (a.clinica) {
    // Mínimo legal: sin ficha clínica; lo administrativo que sí puede servirle.
    perms.add("PATIENTS");
    perms.add("SEGUIMIENTO");
    notices.push({ tone: "warning", text: CLINICAL_DENIED_NOTICE });
  }
  if (a.pacientes === "recepcion" || a.pacientes === "ambas") {
    perms.add("AGENDA");
    perms.add("PATIENTS");
  }
  if (a.pacientes === "redes" || a.pacientes === "ambas") {
    perms.add("CHAT_META");
    perms.add("LEADS");
  }
  if (a.dinero === "caja" || a.dinero === "finanzas") perms.add("CAJA");
  if (a.dinero === "finanzas") {
    perms.add("REPORTES");
    perms.add("LIQUIDACIONES");
  }
  if (a.equipo) perms.add("USERS");
  extra.forEach((p) => perms.add(p));

  if (!a.atiende) {
    if (a.pacientes === "recepcion" || a.pacientes === "ambas") home = "recepcion";
    else if (a.dinero !== "no") home = "finanzas";
    else if (a.pacientes === "redes") home = "comercial";
    else if (a.equipo) home = "administracion";
  }

  return { baseRole, permissions: enforceLegalMinimum(baseRole, Array.from(perms)), homeVariant: home, hiddenModules: [], notices };
}

/** Regla dura (también en la API): la ficha clínica solo para el rol Profesional de salud. */
export function enforceLegalMinimum(baseRole: string, permissions: readonly string[]): UserPermission[] {
  const list = normalizePermissions(permissions);
  return baseRole === "DOCTOR" ? list : list.filter((p) => !CLINICAL_PERMISSIONS.includes(p));
}

export type TemplateKey = "CONTADOR" | "RECEPCION" | "COORDINADOR" | "MARKETING";

export const TEMPLATES: Record<TemplateKey, { name: string; description: string; answers: WizardAnswers; extra?: UserPermission[] }> = {
  CONTADOR: {
    name: "Contador",
    description: "Sin acceso clínico. Inicio de caja: cobros, liquidaciones, boletas, reportes y exportaciones.",
    answers: { name: "Contador", atiende: false, clinica: false, pacientes: "no", dinero: "finanzas", equipo: false },
  },
  RECEPCION: {
    name: "Recepción",
    description: "Agenda, recibe y cobra; responde WhatsApp e interesados. Sin ficha clínica.",
    answers: { name: "Recepción", atiende: false, clinica: false, pacientes: "ambas", dinero: "caja", equipo: false },
  },
  COORDINADOR: {
    name: "Coordinador clínico",
    description: "Organiza agenda, boxes, tratamientos y al equipo. Ve el avance de los tratamientos, no la ficha clínica.",
    answers: { name: "Coordinador clínico", atiende: false, clinica: true, pacientes: "recepcion", dinero: "no", equipo: true },
    extra: ["TREATMENTS", "BOXES"],
  },
  MARKETING: {
    name: "Marketing",
    description: "Interesados, mensajes por redes, campañas y formularios. Sin agenda, sin caja y sin datos clínicos.",
    answers: { name: "Marketing", atiende: false, clinica: false, pacientes: "redes", dinero: "no", equipo: false },
    extra: ["CAMPANAS"],
  },
};

export function proposeFromTemplate(key: TemplateKey) {
  const t = TEMPLATES[key];
  return proposeProfile(t.answers, t.extra ?? []);
}

/** Cargos listos para usar, en palabras simples. Los ofrecen «Cargos» y «Agregar persona». */
export type PresetKey = TemplateKey | "PROFESIONAL";
export const ROLE_PRESETS: { key: PresetKey; name: string; hint: string }[] = [
  { key: "PROFESIONAL", name: "Profesional que atiende", hint: "Ve su agenda, atiende y escribe fichas." },
  { key: "RECEPCION", name: "Recepción", hint: "Agenda, recibe, cobra y responde mensajes. No ve fichas clínicas." },
  { key: "COORDINADOR", name: "Coordinación", hint: "Organiza la agenda, los boxes, los precios y al equipo. No ve fichas clínicas." },
  { key: "CONTADOR", name: "Contabilidad", hint: "Ve la caja y los reportes, y prepara el pago a profesionales." },
  { key: "MARKETING", name: "Marketing", hint: "Responde las redes, sigue a los interesados y envía campañas." },
];

export function roleFromPreset(key: PresetKey): Proposal {
  if (key !== "PROFESIONAL") return proposeFromTemplate(key);
  return proposeProfile({ name: "", atiende: true, clinica: true, pacientes: "no", dinero: "no", equipo: false });
}

/** "Así verá Zensya esta persona": el menú que tendría con ese perfil (mismo cálculo que la barra lateral). */
export function previewMenu(p: { baseRole: string; permissions: readonly string[]; hiddenModules?: readonly string[] }) {
  return modulesFor({ role: p.baseRole, permissions: p.permissions, hiddenModules: p.hiddenModules ?? [] }).map((m) => ({ key: m.key, label: m.label, group: m.group }));
}

/** Todos los módulos a los que el perfil da acceso (para poder ocultar alguno del menú). */
export function accessibleModules(p: { baseRole: string; permissions: readonly string[] }) {
  return modulesFor({ role: p.baseRole, permissions: p.permissions }).map((m) => ({ key: m.key, label: m.label }));
}
