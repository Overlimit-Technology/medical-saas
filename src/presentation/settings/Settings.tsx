"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  UserCircle,
  Mail,
  KanbanSquare,
  ChevronLeft,
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  FileText,
  Coins,
  ShieldCheck,
  DoorOpen,
  Pill,
  UserCog,
  Wallet,
  HeartPulse,
  Receipt,
  Bell,
  LayoutGrid,
  Sparkles,
  IdCard,
  Palette,
  Megaphone,
  SlidersHorizontal,
  Plug,
  CreditCard,
  History,
  MessageCircle, Wrench, Handshake, KeyRound } from "lucide-react";
import { ProfileRepositoryHttp } from "@/data/profile/ProfileRepository";
import { GetMyProfileUseCase } from "@/domain/profile/usecases/ProfileUseCases";
import CrmTab from "./tabs/CrmTab";
import BookingTab from "./tabs/BookingTab";
import EmailTab from "./tabs/EmailTab";
import SharedSessionsTab from "./tabs/SharedSessionsTab";
import TwoFactorPolicyCard from "./tabs/TwoFactorPolicyCard";
import OverbookingTab from "./tabs/OverbookingTab";
import ClinicalAiTab from "./tabs/ClinicalAiTab";
import MassMessagingTab from "./tabs/MassMessagingTab";
import MessagingTab from "./tabs/MessagingTab";
import ConsentTab from "./tabs/ConsentTab";
import SettingsHub, { type SettingItem } from "./SettingsHub";
import { Loading, PageHead, Segmented, View } from "@/presentation/ui/zs";

type AdminView = "landing" | "comunicaciones" | "seguridad" | "agenda" | "ia";

const AMBITOS = [
  { id: "clinica" as const, title: "Clínica", text: "Agenda, pacientes, tratamientos, fichas, portal y boxes.", icon: CalendarDays },
  { id: "crm" as const, title: "CRM", text: "Interesados, conversaciones, campañas, automatizaciones y reportes.", icon: KanbanSquare },
];

/** Opciones que solo son del CRM, las que se comparten y el resto (de la clínica). */
const CRM_ONLY = new Set(["crm", "mass", "crm-settings"]);
const SHARED = new Set(["users", "profiles", "team-vacations", "reception-panel", "payouts", "security", "history", "plan", "team-notifications", "crm-integrations"]);
function enAmbito(id: string, ambito: "clinica" | "crm" | null) {
  if (ambito === "crm") return CRM_ONLY.has(id) || SHARED.has(id);
  if (ambito === "clinica") return !CRM_ONLY.has(id);
  return true;
}
type ComunicacionesTab = "contactabilidad" | "mensajeria" | "consentimiento" | "crm" | "reserva" | "masivos";

export default function Settings() {
  const getMyProfileUseCase = useMemo(() => new GetMyProfileUseCase(new ProfileRepositoryHttp()), []);
  const [me, setMe] = useState<{ role: string | null; id: string }>({ role: null, id: "anon" });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getMyProfileUseCase
      .execute()
      .then((profile) => setMe({ role: profile.role, id: profile.id }))
      .catch(() => setMe({ role: null, id: "anon" }))
      .finally(() => setLoading(false));
  }, [getMyProfileUseCase]);

  if (loading) return <Loading shape="cards" />;
  // Accesos fijados y recientes de cada persona (en este navegador).
  const storageKey = `zs-settings:${me.id}`;
  if (me.role === "ADMIN") return <AdminSettings storageKey={storageKey} />;
  return <StaffSettings role={me.role} storageKey={storageKey} />;
}

// Lo personal vive en Mi cuenta; aquí se busca y se entra a cada ajuste.
const PERSONAL: SettingItem[] = [
  { id: "me", group: "Mi cuenta", title: "Mis datos y foto", description: "Nombre, correo, teléfono y contraseña.", href: "/mi-cuenta", icon: UserCircle, keywords: "perfil nombre foto contraseña clave correo cuenta" },
  { id: "my-vacations", group: "Mi cuenta", title: "Mis vacaciones", description: "Pide días y revisa cuántos te quedan.", href: "/mi-cuenta?tab=vacaciones", icon: CalendarDays, keywords: "vacaciones dias libres ausencia permiso" },
];

type Summary = {
  boxes: number;
  treatments: number;
  team: number;
  vacationsPending: number;
  bookingEnabled: boolean;
  overbookingEnabled: boolean;
  overbookingMaxPerDay: number;
  portalEnabled: boolean;
  sharedSessionsEnabled: boolean;
  clinicalAiEnabled: boolean;
  massMessagingEnabled: boolean;
  brandColor: string | null;
  hasLogo: boolean;
};

/** Estado corto de cada ajuste (cuántos hay, qué está encendido). null mientras carga. */
function useSettingsSummary(enabled: boolean) {
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    if (!enabled) return;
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
  }, [enabled]);
  return summary;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const onOff = (on: boolean | undefined, yes: string, no: string): SettingItem["status"] =>
  on === undefined ? null : on ? { label: yes, tone: "on" } : { label: no, tone: "off" };

// =============================================================================
// ADMIN
// =============================================================================

function AdminSettings({ storageKey }: { storageKey: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const requested = params.get("vista");
  const view: AdminView =
    requested === "comunicaciones" || requested === "seguridad" || requested === "agenda" || requested === "ia" ? requested : "landing";
  const [comTab, setComTab] = useState<ComunicacionesTab>(
    (["contactabilidad", "mensajeria", "consentimiento", "crm", "reserva", "masivos"] as const).find((t) => t === params.get("tab")) ?? "contactabilidad"
  );
  const s = useSettingsSummary(view === "landing");

  const back = () => router.push("/configuracion");
  // Ámbito: Clínica o CRM. Lo que se comparte (equipo, tareas, seguridad) sale en los dos.
  const ambito = params.get("ambito") === "crm" ? "crm" : params.get("ambito") === "clinica" ? "clinica" : null;

  if (view === "ia") {
    return (
      <View label="Inteligencia artificial">
        <PageHead back={<BackButton onClick={back} />} tag="Configuración" title="Inteligencia" accent="artificial" lead="Activa o apaga la IA en la ficha clínica de esta sede." />
        <ClinicalAiTab />
      </View>
    );
  }

  if (view === "seguridad") {
    return (
      <View label="Seguridad de acceso">
        <PageHead back={<BackButton onClick={back} />} tag="Configuración" title="Seguridad" accent="de acceso" lead="Segundo factor para Administración y varias personas en un mismo computador, con bloqueo automático." />
        <div className="space-y-4">
          <TwoFactorPolicyCard />
          <SharedSessionsTab />
        </div>
      </View>
    );
  }

  if (view === "agenda") {
    return (
      <View label="Agenda y sobrecupos">
        <PageHead back={<BackButton onClick={back} />} tag="Configuración" title="Agenda" accent="y sobrecupos" lead="Cuándo se puede agendar encima de una hora tomada." />
        <OverbookingTab />
      </View>
    );
  }

  if (view === "comunicaciones") {
    return (
      <View label="Correos, CRM y reserva online">
        <PageHead back={<BackButton onClick={back} />} tag="Configuración" title="Correos, CRM" accent="y reserva online" lead="Qué se envía solo, cuándo y a quién." />
        <Segmented
          label="Secciones"
          value={comTab}
          onChange={setComTab}
          items={[
            { id: "contactabilidad", label: "Avisos automáticos", icon: Mail },
            { id: "mensajeria", label: "Mensajería", icon: MessageCircle },
            { id: "consentimiento", label: "Consentimiento", icon: ShieldCheck },
            { id: "crm", label: "CRM", icon: KanbanSquare },
            { id: "reserva", label: "Reserva online", icon: CalendarDays },
            { id: "masivos", label: "Envíos masivos", icon: Megaphone },
          ]}
        />
        {comTab === "contactabilidad" && <EmailTab />}
        {comTab === "mensajeria" && <MessagingTab />}
        {comTab === "consentimiento" && <ConsentTab />}
        {comTab === "crm" && <CrmTab />}
        {comTab === "reserva" && <BookingTab />}
        {comTab === "masivos" && <MassMessagingTab />}
      </View>
    );
  }

  if (view === "landing" && !ambito) {
    return (
      <View label="Configuración">
        <PageHead tag="Configuración" title="¿Qué quieres" accent="configurar?" lead="Elige el área. Lo que se comparte, como el equipo y las tareas, aparece en las dos." />
        <div className="grid gap-4 md:grid-cols-2">
          {AMBITOS.map((a, i) => (
            <button
              key={a.id}
              type="button"
              onClick={() => router.push(`/configuracion?ambito=${a.id}`)}
              className="zs-row-in group flex flex-col items-start gap-3 rounded-[20px] border border-slate-200/70 bg-white p-6 text-left transition hover:-translate-y-px hover:border-accent hover:shadow-[0_18px_34px_-22px_rgba(13,27,42,.45)]"
              style={{ "--k": i } as React.CSSProperties}
            >
              <span className="grid h-11 w-11 place-items-center rounded-[14px] bg-accent-mist text-accent-strong">
                <a.icon className="h-5 w-5" strokeWidth={1.9} />
              </span>
              <span className="font-display text-[18px] font-bold text-slate-900">{a.title}</span>
              <span className="text-[13px] leading-relaxed text-slate-500">{a.text}</span>
            </button>
          ))}
        </div>
      </View>
    );
  }

  // Secciones en el orden en que se administra: la clínica, quién entra y qué ve, cómo se avisa,
  // con qué se conecta, el plan, la seguridad y el historial. El buscador recorre todo.
  const items: SettingItem[] = [
    {
      id: "clinic",
      group: "Clínica",
      title: "Personalización",
      description: "Logo, color, nombre y datos de contacto.",
      href: "/configuracion/personalizacion",
      icon: Palette,
      keywords: "logo color colores marca personalizar nombre direccion telefono correo sitio web sede tema",
      swatch: s ? (s.brandColor ?? "#50c9d5") : null,
      status: s && !s.hasLogo ? { label: "Sin logo", tone: "info" } : null,
    },
    { id: "boxes", group: "Clínica", title: "Boxes y salas", description: "Dónde se atiende.", href: "/configuracion/boxes", icon: DoorOpen, keywords: "sala box consulta recursos mapa", status: s ? { label: plural(s.boxes, "box", "boxes"), tone: "info" } : null },
    { id: "resources", group: "Clínica", title: "Salas y equipos", description: "Recursos que se reservan con la cita.", href: "/configuracion/recursos", icon: Wrench, keywords: "recurso recursos equipo equipos sala salas mantencion mantención laser maquina reservar" },
    { id: "holidays", group: "Clínica", title: "Feriados y cierres", description: "Días en que la sede no atiende.", href: "/configuracion/feriados", icon: CalendarOff, keywords: "feriado feriados cierre cerrado festivo vacaciones sede dia libre region" },
    { id: "treatments", group: "Clínica", title: "Tratamientos y servicios", description: "Catálogo con precios y códigos.", href: "/configuracion/tratamientos", icon: Pill, keywords: "servicios precios fonasa prestaciones arancel", status: s ? { label: plural(s.treatments, "servicio", "servicios"), tone: "info" } : null },
    { id: "agreements", group: "Clínica", title: "Convenios", description: "Isapres, empresas y seguros con su tarifa.", href: "/configuracion/convenios", icon: Handshake, keywords: "convenio convenios isapre empresa seguro cobertura copago tarifa afiliado cuentas por cobrar" },
    { id: "forms", group: "Clínica", title: "Fichas clínicas", description: "Plantillas por especialidad.", href: "/plantillas", icon: FileText, keywords: "plantillas formulario anamnesis ficha" },
    {
      id: "overbooking",
      group: "Clínica",
      title: "Sobrecupos",
      description: "Citas extra encima de horas tomadas.",
      href: "/configuracion?vista=agenda",
      icon: CalendarPlus,
      keywords: "sobrecupo sobrecupos agenda extra cupo tope limite",
      status: s ? (s.overbookingEnabled ? { label: `Hasta ${s.overbookingMaxPerDay} al día`, tone: "on" } : { label: "Apagados", tone: "off" }) : null,
    },
    { id: "clinical-ai", group: "Clínica", title: "IA en la ficha clínica", description: "Dictado y nota sugerida.", href: "/configuracion?vista=ia", icon: Sparkles, keywords: "inteligencia artificial ia dictado transcripcion nota asistente", status: onOff(s?.clinicalAiEnabled, "Encendida", "Apagada") },
    { id: "portal", group: "Clínica", title: "Portal del paciente", description: "Donde tus pacientes ven sus citas.", href: "/configuracion/portal", icon: HeartPulse, keywords: "portal pacientes enlace cuenta", status: onOff(s?.portalEnabled, "Activo", "Apagado") },
    { id: "booking", group: "Clínica", title: "Reserva online", description: "Enlace público para reservar horas.", href: "/configuracion?vista=comunicaciones&tab=reserva", icon: CalendarDays, keywords: "link reserva agendamiento online web", status: onOff(s?.bookingEnabled, "Activa", "Apagada") },
    { id: "users", group: "Usuarios y permisos", title: "Equipo y permisos", description: "Profesionales, recepción y qué ve cada uno.", href: "/equipo", icon: UserCog, keywords: "usuarios doctores equipo roles permisos personas invitar", status: s ? { label: plural(s.team, "persona", "personas"), tone: "info" } : null },
    { id: "profiles", group: "Usuarios y permisos", title: "Perfiles y cargos", description: "Permisos por cargo, para asignar al tiro.", href: "/equipo/perfiles", icon: IdCard, keywords: "perfil cargo rol permisos plantilla acceso" },
    {
      id: "team-vacations",
      group: "Usuarios y permisos",
      title: "Vacaciones del equipo",
      description: "Límites y solicitudes por aprobar.",
      href: "/vacaciones",
      icon: CalendarDays,
      keywords: "ausencias aprobar dias vacaciones",
      status: s && s.vacationsPending > 0 ? { label: `${plural(s.vacationsPending, "solicitud", "solicitudes")} por aprobar`, tone: "warn" } : null,
    },
    { id: "reception-panel", group: "Usuarios y permisos", title: "Panel de recepción", description: "El inicio que ve el equipo la primera vez.", href: "/configuracion/panel-recepcion", icon: LayoutGrid, keywords: "panel inicio widgets recepcion secretaria predeterminado" },
    { id: "payouts", group: "Usuarios y permisos", title: "Liquidaciones", description: "Pago mensual a cada profesional.", href: "/liquidaciones", icon: Wallet, keywords: "honorarios boletas sii pagos sueldo" },
    { id: "emails", group: "Notificaciones", title: "Avisos automáticos", description: "Confirmaciones, recordatorios y bienvenidas.", href: "/configuracion?vista=comunicaciones", icon: Mail, keywords: "correo email recordatorio confirmacion whatsapp plantilla aviso" },
    { id: "messaging", group: "Notificaciones", title: "Mensajería", description: "WhatsApp de la sede, plantillas y envío de prueba.", href: "/configuracion?vista=comunicaciones&tab=mensajeria", icon: MessageCircle, keywords: "whatsapp meta plantillas recordatorio mensajes calidad numero prueba" },
    { id: "mass", group: "Notificaciones", title: "Envíos masivos", description: "Eventos y promociones por correo a pacientes.", href: "/configuracion?vista=comunicaciones&tab=masivos", icon: Megaphone, keywords: "masivo correo promociones eventos difusion newsletter marketing campaña", status: onOff(s?.massMessagingEnabled, "Activos", "Apagados") },
    { id: "team-notifications", group: "Notificaciones", title: "Mis avisos", description: "Citas, llegadas y mensajes que te llegan.", href: "/notificaciones", icon: Bell, keywords: "avisos alertas campana notificaciones" },
    { id: "crm", group: "Integraciones", title: "CRM", description: "Canales, etapas y asistente.", href: "/configuracion?vista=comunicaciones&tab=crm", icon: KanbanSquare, keywords: "leads interesados whatsapp instagram messenger agente ia etapas" },
    { id: "crm-integrations", group: "Integraciones", title: "Meta, WhatsApp, Google y correo", description: "Conecta las cuentas que traen y envían mensajes.", href: "/crm/ajustes/integraciones", icon: Plug, keywords: "meta facebook instagram whatsapp google gmail correo conectar integracion api ads anuncios" },
    { id: "api", group: "Integraciones", title: "API y webhooks", description: "Llaves para que otros sistemas lean tus datos.", href: "/configuracion/api", icon: KeyRound, keywords: "api llave token integracion webhook desarrolladores sistema externo conectar" },
    { id: "crm-settings", group: "Integraciones", title: "Ajustes del CRM", description: "Horas de silencio, resumen diario y modo privado.", href: "/crm/ajustes", icon: SlidersHorizontal, keywords: "silencio resumen diario privado" },
    { id: "payments", group: "Facturación y plan", title: "Pagos en línea", description: "Conecta Mercado Pago para cobrar en línea y en máquinas Point.", href: "/configuracion/pagos", icon: CreditCard, keywords: "pagos en linea mercado pago klap point webpay cobrar tarjeta abono devolucion" },
    { id: "plan", group: "Facturación y plan", title: "Plan y facturación", description: "Tu plan, su estado y el valor mensual.", href: "/configuracion/plan", icon: CreditCard, keywords: "plan suscripcion pago factura cobro precio prueba" },
    {
      id: "security",
      group: "Seguridad",
      title: "Seguridad de acceso",
      description: "Equipos compartidos y bloqueo automático.",
      href: "/configuracion?vista=seguridad",
      icon: ShieldCheck,
      keywords: "sesiones pin bloqueo compartido contraseña",
      status: onOff(s?.sharedSessionsEnabled, "Equipo compartido", "Apagada"),
    },
    { id: "history", group: "Historial de actividades", title: "Historial de actividades", description: "Quién hizo qué y cuándo. Filtra y exporta.", href: "/configuracion/historial", icon: History, keywords: "auditoria registro actividad log seguridad accesos inicios sesion exportar csv quien" },
    ...PERSONAL,
  ];

  return (
    <View label="Configuración">
      <PageHead tag="Configuración" title="¿Qué quieres" accent="ajustar hoy?" lead="Busca, fija lo que más usas y entra directo." />
      <div className="mb-4">
        <Segmented
          label="Área"
          value={ambito ?? "clinica"}
          onChange={(v) => router.push(`/configuracion?ambito=${v}`)}
          items={AMBITOS.map((a) => ({ id: a.id, label: a.title, icon: a.icon }))}
        />
      </div>
      <SettingsHub
        items={items.filter((item) => enAmbito(item.id, ambito))}
        defaults={["clinic", "users", "emails", "treatments", "booking", "boxes"]}
        storageKey={storageKey}
        placeholder="Buscar: logo, correo, boxes, permisos, vacaciones…"
      />
    </View>
  );
}

// =============================================================================
// PROFESIONAL Y SECRETARIA
// =============================================================================

function StaffSettings({ role, storageKey }: { role: string | null; storageKey: string }) {
  const items: SettingItem[] = [
    ...PERSONAL,
    ...(role === "DOCTOR"
      ? [{ id: "boleta", group: "Mi cuenta", title: "Mi boleta de honorarios", description: "Datos para emitir tu boleta del mes.", href: "/mi-cuenta?tab=boleta", icon: Receipt, keywords: "boleta sii honorarios" }]
      : []),
    { id: "my-payouts", group: "Mi cuenta", title: "Mis liquidaciones", description: "Lo que te corresponde cada mes.", href: "/mi-cuenta?tab=liquidaciones", icon: Coins, keywords: "pagos sueldo liquidacion" },
    { id: "forms", group: "Trabajo clínico", title: "Fichas clínicas", description: "Plantillas que usas en tus consultas.", href: "/plantillas", icon: FileText, keywords: "plantillas formulario anamnesis" },
    { id: "notifications", group: "Trabajo clínico", title: "Notificaciones", description: "Avisos de citas, llegadas y mensajes.", href: "/notificaciones", icon: Bell, keywords: "avisos alertas" },
  ];

  return (
    <View label="Configuración">
      <PageHead tag="Configuración" title="Tus" accent="ajustes" lead="Busca, fija lo que más usas y entra directo." />
      <SettingsHub items={items} defaults={["me", "my-vacations", "my-payouts", "forms", "notifications"]} storageKey={storageKey} />
    </View>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Volver a Configuración"
      className="mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-accent"
    >
      <ChevronLeft className="h-5 w-5" strokeWidth={1.8} />
    </button>
  );
}
