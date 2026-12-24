/**
 * Qué crea la demo: clínicas, cuentas, profesionales, prestaciones y pacientes. Todo con ids fijos que empiezan con
 * `demo_` para poder reconocerlo y borrarlo sin tocar nada más.
 */
import type { TemplateKey } from "@/lib/profiles";
import { demoEmail } from "./lib";

export const CLINICS = {
  centro: {
    id: "demo_clinic_centro",
    name: "Centro Médico Demo Zensya",
    city: "Santiago",
    regionCode: "CL-RM",
    address: "Av. Providencia 1234, of. 502, Providencia",
    phone: "+56 2 2900 0000",
    plan: "enterprise",
    portalSlug: "demo-zensya",
    bookingKey: "demo-zensya-centro",
    reviewGateKey: "demo-zensya-opinion",
    requestKey: "demo-zensya-solicitud",
    webChatKey: "demo-zensya-chat",
  },
  vina: {
    id: "demo_clinic_vina",
    name: "Centro Médico Demo Zensya · Viña",
    city: "Viña del Mar",
    regionCode: "CL-VS",
    address: "Av. Libertad 900, Viña del Mar",
    phone: "+56 32 290 0000",
    plan: "enterprise",
    portalSlug: "demo-zensya-vina",
    bookingKey: "demo-zensya-vina",
    reviewGateKey: "demo-zensya-vina-opinion",
    requestKey: "demo-zensya-vina-solicitud",
    webChatKey: "demo-zensya-vina-chat",
  },
  basica: {
    id: "demo_clinic_basica",
    name: "Clínica Demo Básica",
    city: "Concepción",
    regionCode: "CL-BI",
    address: "Barros Arana 700, Concepción",
    phone: "+56 41 290 0000",
    plan: "basic",
    portalSlug: "demo-zensya-basica",
    bookingKey: "demo-zensya-basica",
    reviewGateKey: "demo-zensya-basica-opinion",
    requestKey: "demo-zensya-basica-solicitud",
    webChatKey: "demo-zensya-basica-chat",
  },
} as const;
export type ClinicKey = keyof typeof CLINICS;
export const DEMO_CLINIC_IDS = Object.values(CLINICS).map((c) => c.id);

type StaffDef = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: "ADMIN" | "SECRETARY" | "DOCTOR";
  clinics: ClinicKey[];
  /** Perfil de acceso (cargo) con su plantilla. */
  profile?: { name: string; template: TemplateKey };
  doctor?: { specialty: string; professionSlug: string; rutBody: number; attention: string[]; payMode: "COMMISSION" | "SPLIT"; perDay: number; durations: number };
  what: string;
};

export const STAFF: StaffDef[] = [
  { id: "demo_u_direccion", email: demoEmail("direccion"), firstName: "Carolina", lastName: "Fuentes", role: "ADMIN", clinics: ["centro", "vina"], what: "Administradora y dueña: todo, en las dos sedes" },
  { id: "demo_u_admin_basica", email: demoEmail("admin.basica"), firstName: "Rodrigo", lastName: "Pizarro", role: "ADMIN", clinics: ["basica"], what: "Administrador de una clínica con plan Básico (límites y módulos bloqueados)" },
  { id: "demo_u_recepcion", email: demoEmail("recepcion"), firstName: "Valentina", lastName: "Soto", role: "SECRETARY", clinics: ["centro", "vina"], profile: { name: "Recepción", template: "RECEPCION" }, what: "Recepción: agenda, sala de espera, cobros y lista de espera" },
  { id: "demo_u_contador", email: demoEmail("contador"), firstName: "Felipe", lastName: "Araya", role: "SECRETARY", clinics: ["centro"], profile: { name: "Contador", template: "CONTADOR" }, what: "Contador: caja, gastos, flujo, liquidaciones y reportes" },
  { id: "demo_u_coordinacion", email: demoEmail("coordinacion"), firstName: "Daniela", lastName: "Muñoz", role: "SECRETARY", clinics: ["centro"], profile: { name: "Coordinación", template: "COORDINADOR" }, what: "Coordinación: tareas, equipo y seguimiento" },
  { id: "demo_u_marketing", email: demoEmail("marketing"), firstName: "Ignacio", lastName: "Rojas", role: "SECRETARY", clinics: ["centro"], profile: { name: "Marketing", template: "MARKETING" }, what: "Marketing: CRM, campañas, captación y reputación" },
  {
    id: "demo_u_medicina",
    email: demoEmail("medicina"),
    firstName: "Andrés",
    lastName: "Contreras",
    role: "DOCTOR",
    clinics: ["centro", "vina"],
    doctor: { specialty: "Medicina general", professionSlug: "medico", rutBody: 13456782, attention: ["medicina.primera", "medicina.control", "medicina.examenes"], payMode: "COMMISSION", perDay: 3, durations: 30 },
    what: "Médico general (se liquida por comisión): consulta por etapas, órdenes de examen, recetas",
  },
  {
    id: "demo_u_odontologia",
    email: demoEmail("odontologia"),
    firstName: "Josefina",
    lastName: "Vergara",
    role: "DOCTOR",
    clinics: ["centro"],
    doctor: { specialty: "Odontología", professionSlug: "odontologo", rutBody: 15234567, attention: ["odontologia.evaluacion", "odontologia.procedimiento", "odontologia.control"], payMode: "SPLIT", perDay: 2, durations: 45 },
    what: "Odontóloga: presupuestos, radiografías y consentimientos",
  },
  {
    id: "demo_u_kinesiologia",
    email: demoEmail("kinesiologia"),
    firstName: "Matías",
    lastName: "Herrera",
    role: "DOCTOR",
    clinics: ["centro"],
    doctor: { specialty: "Kinesiología", professionSlug: "kinesiologo", rutBody: 16789012, attention: ["kinesiologia.evaluacion", "kinesiologia.sesion", "kinesiologia.reevaluacion"], payMode: "SPLIT", perDay: 3, durations: 45 },
    what: "Kinesiólogo: planes de sesiones, sesiones grupales y sala kine",
  },
  {
    id: "demo_u_psicologia",
    email: demoEmail("psicologia"),
    firstName: "Antonia",
    lastName: "Lagos",
    role: "DOCTOR",
    clinics: ["centro"],
    doctor: { specialty: "Psicología", professionSlug: "psicologo", rutBody: 17654321, attention: ["psicologia.entrevista", "psicologia.seguimiento", "psicologia.seguimiento"], payMode: "SPLIT", perDay: 2, durations: 50 },
    what: "Psicóloga: ficha propia de psicología y sesiones recurrentes",
  },
  {
    id: "demo_u_nutricion",
    email: demoEmail("nutricion"),
    firstName: "Camila",
    lastName: "Bravo",
    role: "DOCTOR",
    clinics: ["centro"],
    doctor: { specialty: "Nutrición", professionSlug: "nutricionista", rutBody: 18234569, attention: ["nutricion.primera", "nutricion.control", "nutricion.control"], payMode: "SPLIT", perDay: 2, durations: 40 },
    what: "Nutricionista (se liquida por % de la clínica): controles y documentos",
  },
  {
    id: "demo_u_dermatologia",
    email: demoEmail("dermatologia"),
    firstName: "Isidora",
    lastName: "Pérez",
    role: "DOCTOR",
    clinics: ["centro"],
    doctor: { specialty: "Dermatología y estética", professionSlug: "medico", rutBody: 14567893, attention: ["dermo.evaluacion", "dermo.procedimiento", "dermo.control"], payMode: "SPLIT", perDay: 2, durations: 45 },
    what: "Dermatóloga y estética: fotos clínicas, presupuestos por sesiones y consentimientos",
  },
  {
    id: "demo_u_medicina_basica",
    email: demoEmail("medico.basica"),
    firstName: "Tomás",
    lastName: "Silva",
    role: "DOCTOR",
    clinics: ["basica"],
    doctor: { specialty: "Medicina general", professionSlug: "medico", rutBody: 12987654, attention: ["medicina.primera", "medicina.control"], payMode: "SPLIT", perDay: 3, durations: 30 },
    what: "Médico de la clínica Básica",
  },
];
export const DEMO_USER_IDS = STAFF.map((u) => u.id);

/** Prestaciones por especialidad (precio de lista en pesos). */
export const TREATMENTS: Record<string, Array<{ key: string; name: string; price: number; fonasa?: string }>> = {
  medicina: [
    { key: "med_consulta", name: "Consulta medicina general", price: 35000, fonasa: "0101001" },
    { key: "med_control", name: "Control medicina general", price: 25000 },
    { key: "med_certificado", name: "Certificado médico", price: 10000 },
  ],
  odontologia: [
    { key: "odo_evaluacion", name: "Evaluación odontológica", price: 20000 },
    { key: "odo_limpieza", name: "Limpieza dental (destartraje)", price: 45000 },
    { key: "odo_resina", name: "Restauración con resina", price: 55000 },
    { key: "odo_endodoncia", name: "Endodoncia unirradicular", price: 180000 },
    { key: "odo_corona", name: "Corona de porcelana", price: 320000 },
    { key: "odo_rx", name: "Radiografía periapical", price: 12000 },
  ],
  kinesiologia: [
    { key: "kine_evaluacion", name: "Evaluación kinésica", price: 30000 },
    { key: "kine_sesion", name: "Sesión de kinesiología", price: 22000 },
    { key: "kine_grupal", name: "Sesión grupal de pilates terapéutico", price: 12000 },
  ],
  psicologia: [
    { key: "psi_sesion", name: "Sesión de psicoterapia", price: 40000 },
    { key: "psi_entrevista", name: "Primera entrevista psicológica", price: 45000 },
  ],
  nutricion: [
    { key: "nut_consulta", name: "Consulta nutricional", price: 30000 },
    { key: "nut_control", name: "Control nutricional", price: 22000 },
  ],
  dermo: [
    { key: "der_consulta", name: "Consulta dermatológica", price: 45000 },
    { key: "der_peeling", name: "Peeling químico", price: 85000 },
    { key: "der_laser", name: "Sesión láser despigmentante", price: 120000 },
    { key: "der_botox", name: "Toxina botulínica (zona)", price: 180000 },
  ],
};

/** Prestación que se cobra por defecto en la cita de cada profesional. */
export const DEFAULT_TREATMENT: Record<string, string[]> = {
  demo_u_medicina: ["med_consulta", "med_control"],
  demo_u_odontologia: ["odo_evaluacion", "odo_limpieza", "odo_resina"],
  demo_u_kinesiologia: ["kine_sesion", "kine_sesion", "kine_evaluacion"],
  demo_u_psicologia: ["psi_sesion", "psi_sesion", "psi_entrevista"],
  demo_u_nutricion: ["nut_control", "nut_consulta"],
  demo_u_dermatologia: ["der_consulta", "der_peeling", "der_laser"],
  demo_u_medicina_basica: ["med_consulta", "med_control"],
};

export const FIRST_NAMES_F = ["María José", "Camila", "Fernanda", "Javiera", "Constanza", "Catalina", "Valentina", "Daniela", "Francisca", "Antonia", "Paula", "Isidora", "Trinidad", "Macarena", "Carolina", "Gabriela", "Paz", "Josefa", "Ignacia", "Florencia", "Marcela", "Sofía", "Rocío", "Verónica"];
export const FIRST_NAMES_M = ["Benjamín", "Vicente", "Martín", "Matías", "Joaquín", "Agustín", "Tomás", "Cristóbal", "Sebastián", "Nicolás", "Diego", "Felipe", "Ignacio", "Gonzalo", "Javier", "Rodrigo", "Pablo", "Francisco", "Esteban", "Claudio"];
export const LAST_NAMES = ["González", "Muñoz", "Rojas", "Díaz", "Pérez", "Soto", "Contreras", "Silva", "Martínez", "Sepúlveda", "Morales", "Rodríguez", "López", "Fuentes", "Hernández", "Torres", "Araya", "Flores", "Espinoza", "Valenzuela", "Castillo", "Tapia", "Reyes", "Gutiérrez", "Castro", "Pizarro", "Álvarez", "Vásquez", "Sánchez", "Fernández", "Ramírez", "Carrasco", "Gómez", "Cortés", "Herrera", "Núñez", "Jara", "Vergara", "Rivera", "Figueroa"];
export const COMUNAS = ["Providencia", "Ñuñoa", "Las Condes", "Santiago", "La Reina", "Macul", "San Miguel", "Vitacura", "Maipú", "La Florida"];

/** Pacientes «vitrina»: todas las pestañas de la ficha llenas. Tienen portal del paciente. */
export const SHOWCASE = [
  { key: "marcela", firstName: "Marcela", lastName: "Díaz", second: "Fuentes", gender: "F", birth: "1984-03-14", rutBody: 15873214, doctor: "demo_u_medicina", portal: true },
  { key: "javier", firstName: "Javier", lastName: "Morales", second: "Tapia", gender: "M", birth: "1979-08-02", rutBody: 13652871, doctor: "demo_u_odontologia", portal: false },
  { key: "francisca", firstName: "Francisca", lastName: "Torres", second: "Reyes", gender: "F", birth: "1991-11-23", rutBody: 17892345, doctor: "demo_u_kinesiologia", portal: true },
  { key: "sofia", firstName: "Sofía", lastName: "Castillo", second: "Núñez", gender: "F", birth: "1996-05-30", rutBody: 19456123, doctor: "demo_u_dermatologia", portal: true },
] as const;
