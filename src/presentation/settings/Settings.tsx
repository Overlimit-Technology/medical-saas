"use client";

import { useEffect, useMemo, useState } from "react";
import { UserCircle, Building2, Mail, KanbanSquare, ChevronLeft, CalendarDays, FileText, Coins, ShieldCheck, ListChecks, UsersRound } from "lucide-react";
import { ProfileRepositoryHttp } from "@/data/profile/ProfileRepository";
import { GetMyProfileUseCase } from "@/domain/profile/usecases/ProfileUseCases";
import ProfileTab from "./tabs/ProfileTab";
import CrmTab from "./tabs/CrmTab";
import BookingTab from "./tabs/BookingTab";
import EmailTab from "./tabs/EmailTab";
import SharedSessionsTab from "./tabs/SharedSessionsTab";
import dynamic from "next/dynamic";

const VacationSettings = dynamic(
  () => import("@/presentation/vacations/VacationSettings"),
  { ssr: false },
);
const MyLiquidacionesTab = dynamic(
  () => import("./tabs/MyLiquidacionesTab"),
  { ssr: false },
);

type AdminView = "landing" | "perfil" | "comunicaciones" | "seguridad";
type ComunicacionesTab = "contactabilidad" | "crm" | "reserva";
type DoctorTab = "perfil" | "vacaciones" | "fichas" | "liquidaciones";

export default function Settings() {
  const getMyProfileUseCase = useMemo(() => {
    return new GetMyProfileUseCase(new ProfileRepositoryHttp());
  }, []);

  const [role, setRole] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const profile = await getMyProfileUseCase.execute();
        setRole(profile.role);
        setPermissions(profile.permissions ?? []);
      } catch {
        setRole(null);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [getMyProfileUseCase]);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-accent border-t-[#19b3bc]" />
      </div>
    );
  }

  if (role === "ADMIN") {
    return <AdminSettings />;
  }

  return <StaffSettings role={role} permissions={permissions} />;
}

// =============================================================================
// ADMIN VIEW — 3 module cards landing + sub-views
// =============================================================================

/** ?tab=vacaciones (enlace "Mis vacaciones" del menú de la persona). */
function initialTab() {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("tab");
}

function AdminSettings() {
  const [view, setView] = useState<AdminView>(() => (initialTab() === "vacaciones" ? "perfil" : "landing"));
  const [comTab, setComTab] = useState<ComunicacionesTab>("contactabilidad");

  if (view === "perfil") {
    return (
      <div className="space-y-6">
        <SubViewHeader title="Mi cuenta" onBack={() => setView("landing")} />
        <ProfileTab />
        <VacationSettings />
      </div>
    );
  }

  if (view === "seguridad") {
    return (
      <div className="space-y-6">
        <SubViewHeader title="Seguridad de acceso" onBack={() => setView("landing")} />
        <SharedSessionsTab />
      </div>
    );
  }

  if (view === "comunicaciones") {
    return (
      <div className="space-y-6">
        <SubViewHeader title="Comunicaciones" onBack={() => setView("landing")} />

        <div className="flex gap-1 rounded-2xl border border-line bg-surface-2 p-1">
          <TabButton
            active={comTab === "contactabilidad"}
            onClick={() => setComTab("contactabilidad")}
            icon={Mail}
            label="Contactabilidad"
          />
          <TabButton
            active={comTab === "crm"}
            onClick={() => setComTab("crm")}
            icon={KanbanSquare}
            label="Interesados"
          />
          <TabButton
            active={comTab === "reserva"}
            onClick={() => setComTab("reserva")}
            icon={CalendarDays}
            label="Reserva online"
          />
        </div>

        {comTab === "contactabilidad" && <EmailTab />}
        {comTab === "crm" && <CrmTab />}
        {comTab === "reserva" && <BookingTab />}
      </div>
    );
  }

  // Landing
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-ink">Configuración</h1>
        <p className="mt-1 text-sm text-ink-2">Datos de la sede, reserva online, correos, tareas automáticas y seguridad.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <ModuleCard
          icon={UserCircle}
          title="Mi cuenta"
          description="Datos personales, foto y vacaciones"
          color="bg-accent"
          onClick={() => setView("perfil")}
        />
        <ModuleCard
          icon={Building2}
          title="Clínica"
          description="Datos institucionales, boxes y equipo"
          color="bg-accent"
          onClick={() => window.location.assign("/configuracion/sede")}
        />
        <ModuleCard
          icon={Mail}
          title="Contactabilidad & CRM"
          description="Emails, WhatsApp, redes y agentes IA"
          color="bg-accent"
          onClick={() => setView("comunicaciones")}
        />
        <ModuleCard
          icon={UsersRound}
          title="Perfiles y cargos"
          description="Qué puede hacer cada cargo: Contador, Recepción, Marketing…"
          color="bg-accent"
          onClick={() => window.location.assign("/equipo/perfiles")}
        />
        <ModuleCard
          icon={ListChecks}
          title="Tareas automáticas"
          description="Qué pendientes crea Zensya sola y cuándo"
          color="bg-accent"
          onClick={() => window.location.assign("/configuracion/tareas")}
        />
        <ModuleCard
          icon={ShieldCheck}
          title="Seguridad de acceso"
          description="Sesiones multiples en equipos compartidos"
          color="bg-amber-500"
          onClick={() => setView("seguridad")}
        />
      </div>
    </div>
  );
}

// =============================================================================
// DOCTOR / SECRETARY VIEW — "Mi Cuenta" with tabs
// =============================================================================

const DOCTOR_TABS: { id: DoctorTab; label: string; icon: typeof UserCircle }[] = [
  { id: "perfil", label: "Perfil", icon: UserCircle },
  { id: "vacaciones", label: "Vacaciones", icon: CalendarDays },
  { id: "fichas", label: "Fichas clínicas", icon: FileText },
  { id: "liquidaciones", label: "Liquidaciones", icon: Coins },
];

function StaffSettings({ role, permissions }: { role: string | null; permissions: string[] }) {
  const [tab, setTab] = useState<DoctorTab>(() => (initialTab() === "vacaciones" ? "vacaciones" : "perfil"));
  // Sesión 9: fichas y boletas son del Profesional; Boxes y Tratamientos, de quien tenga el permiso.
  const tabs = DOCTOR_TABS.filter((t) => role === "DOCTOR" || (t.id !== "fichas" && t.id !== "liquidaciones"));
  const sede = [
    permissions.includes("BOXES") ? { href: "/configuracion/boxes", title: "Boxes", description: "Las salas donde se atiende" } : null,
    permissions.includes("TREATMENTS") ? { href: "/configuracion/tratamientos", title: "Tratamientos y precios", description: "Lo que se cobra en esta sede" } : null,
  ].filter((x): x is { href: string; title: string; description: string } => Boolean(x));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-ink">Configuración</h1>
        <p className="mt-1 text-sm text-ink-2">Tu cuenta{sede.length ? " y lo que administras de la sede" : ""}.</p>
      </div>

      {sede.length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {sede.map((x) => (
            <a key={x.href} href={x.href} className="rounded-2xl border border-line bg-surface p-4 shadow-card transition-colors hover:border-accent">
              <span className="block font-semibold text-ink">{x.title}</span>
              <span className="block text-sm text-ink-2">{x.description}</span>
            </a>
          ))}
        </div>
      ) : null}

      <div className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface-2 p-1">
        {tabs.map((t) => (
          <TabButton
            key={t.id}
            active={tab === t.id}
            onClick={() => setTab(t.id)}
            icon={t.icon}
            label={t.label}
          />
        ))}
      </div>

      {tab === "perfil" && <ProfileTab />}
      {tab === "vacaciones" && <VacationSettings />}
      {tab === "fichas" && <FichasClinicasTab />}
      {tab === "liquidaciones" && <MyLiquidacionesTab />}
    </div>
  );
}

// =============================================================================
// Fichas Clinicas — redirect to form-templates
// =============================================================================

function FichasClinicasTab() {
  return (
    <div className="space-y-4">
      <section className="rounded-[28px] border border-line bg-surface p-6 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-warning-soft">
            <FileText className="h-6 w-6 text-warning" />
          </div>
          <div className="flex-1">
            <h3 className="text-base font-semibold text-ink">Fichas clínicas</h3>
            <p className="mt-0.5 text-sm text-ink-2">
              Gestiona las plantillas de fichas clínicas disponibles para tus consultas
            </p>
          </div>
          <a
            href="/plantillas"
            className="rounded-2xl bg-accent px-5 py-3 text-sm font-medium text-on-accent transition-colors hover:bg-accent"
          >
            Ir a fichas
          </a>
        </div>
      </section>
    </div>
  );
}

// =============================================================================
// Shared components
// =============================================================================

function ModuleCard({
  icon: Icon,
  title,
  description,
  color,
  onClick,
}: {
  icon: typeof UserCircle;
  title: string;
  description: string;
  color: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex flex-col items-center gap-4 rounded-[28px] border border-line bg-surface p-8 shadow-sm transition-all hover:border-line hover:shadow-md"
    >
      <div
        className={`flex h-16 w-16 items-center justify-center rounded-2xl ${color} text-on-accent shadow-lg transition-transform group-hover:scale-105`}
      >
        <Icon className="h-8 w-8" strokeWidth={1.8} />
      </div>
      <div className="text-center">
        <h3 className="text-lg font-semibold text-ink">{title}</h3>
        <p className="mt-1 text-sm text-ink-2">{description}</p>
      </div>
    </button>
  );
}

function SubViewHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={onBack}
        className="flex h-10 w-10 items-center justify-center rounded-xl border border-line text-ink-2 transition-colors hover:bg-surface-2"
      >
        <ChevronLeft className="h-5 w-5" />
      </button>
      <div>
        <p className="text-sm text-ink-2">Configuración</p>
        <h1 className="text-2xl font-semibold text-ink">{title}</h1>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon: Icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof UserCircle;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-all ${
        active
          ? "bg-surface text-accent-strong shadow-sm"
          : "text-ink-2 hover:text-ink"
      }`}
    >
      <Icon className="h-4 w-4" strokeWidth={2} />
      {label}
    </button>
  );
}
