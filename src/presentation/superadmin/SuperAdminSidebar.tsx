"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  BookOpen,
  Building2,
  CreditCard,
  FileText,
  FlaskConical,
  Grid2x2,
  Home,
  LayoutDashboard,
  Layers,
  Megaphone,
  Menu,
  Plug,
  LogOut,
  Puzzle,
  Settings,
  Shield,
  Sparkles,
  Users,
  X,
} from "lucide-react";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
};

// Gestion comercial de clientes (clinicas que le pagan a Zensya). /super-admin es el Inicio.
const GESTION: NavItem[] = [
  { href: "/super-admin/gestion", label: "Resumen", icon: LayoutDashboard },
  { href: "/super-admin/clientes", label: "Clientes", icon: Building2 },
  { href: "/super-admin/cobranza", label: "Cobranza", icon: CreditCard },
  { href: "/super-admin/consumo-ia", label: "Consumo de IA", icon: Sparkles },
  { href: "/super-admin/planes", label: "Planes", icon: Layers },
];

// Administracion de la plataforma (las Metricas son el Dashboard que vivia en /super-admin/resumen).
const PLATAFORMA: NavItem[] = [
  { href: "/super-admin/resumen", label: "Métricas", icon: Grid2x2 },
  { href: "/super-admin/usuarios", label: "Usuarios", icon: Users },
  { href: "/super-admin/roles", label: "Roles y permisos", icon: Shield },
  { href: "/super-admin/modulos", label: "Acceso a módulos", icon: Puzzle },
  { href: "/super-admin/recursos", label: "Recursos", icon: BookOpen },
];

// Marketing del sitio web zensya.cl
const MARKETING: NavItem[] = [
  { href: "/super-admin/marketing", label: "Resumen del sitio", icon: BarChart3 },
  { href: "/super-admin/marketing/paginas", label: "Paginas", icon: FileText },
  { href: "/super-admin/marketing/tests", label: "Tests A/B", icon: FlaskConical },
  { href: "/super-admin/marketing/campanas", label: "Campanas y VSL", icon: Megaphone },
  { href: "/super-admin/marketing/pixeles", label: "Pixeles", icon: Plug },
];

// Rutas que solo se marcan activas si coinciden exacto (tienen subsecciones propias en el menú)
const EXACTAS = new Set(["/super-admin", "/super-admin/marketing"]);

type MeResponse = {
  ok: boolean;
  profileName?: string | null;
  session?: { isSuperAdmin?: boolean } | null;
};

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "SA";
  return parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

export default function SuperAdminSidebar() {
  const pathname = usePathname();
  const [name, setName] = useState("Super Admin");
  // En celular el menu se pliega para no empujar el contenido una pantalla hacia abajo.
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const loadMe = async () => {
      try {
        const response = await fetch("/api/auth/me", { cache: "no-store", credentials: "include" });
        const data = (await response.json().catch(() => null)) as MeResponse | null;
        if (!response.ok || !data?.ok) return;
        if (typeof data.profileName === "string" && data.profileName.trim().length > 0) {
          setName(data.profileName.trim());
        }
      } catch {
        // Keep fallback name.
      }
    };

    void loadMe();
  }, []);

  const initials = useMemo(() => getInitials(name), [name]);
  const isItemActive = (href: string) => {
    if (EXACTAS.has(href)) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };
  const settingsActive = isItemActive("/super-admin/configuracion");

  const renderItem = (item: NavItem) => {
    const active = isItemActive(item.href);
    const Icon = item.icon;
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#50c9d5] ${
          active ? "bg-[#153d72] text-white" : "text-[#a8bfdc] hover:bg-[#0f2c54] hover:text-white"
        }`}
      >
        <Icon className="h-4 w-4 shrink-0" strokeWidth={2} />
        <span>{item.label}</span>
      </Link>
    );
  };

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-[#122c55] bg-[#071a34] px-3 py-3 text-white md:h-screen md:w-[232px] md:border-b-0 md:border-r">
      <div className="flex items-center gap-2.5 px-1.5 md:pb-3">
        <img src="/images/branding/Zensya.png" alt="Zensya" className="h-6 w-auto object-contain" />
        <span className="rounded-full bg-[#d8f6ff] px-2.5 py-0.5 text-[11px] font-semibold text-[#0b3a54]">
          Super Admin
        </span>
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-expanded={mobileOpen}
          aria-controls="super-admin-menu"
          aria-label={mobileOpen ? "Cerrar menú" : "Abrir menú"}
          className="ml-auto rounded-lg p-2 text-[#a8bfdc] hover:bg-[#0f2c54] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#50c9d5] md:hidden"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      <div id="super-admin-menu" className={`${mobileOpen ? "flex" : "hidden"} min-h-0 flex-1 flex-col pt-3 md:flex md:pt-0`}>
      <div className="border-t border-[#12315d] pt-3">
        <nav aria-label="Inicio" className="space-y-1">{renderItem({ href: "/super-admin", label: "Inicio", icon: Home })}</nav>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pt-4">
        <p className="px-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#5a759d]">Gestión</p>
        <nav aria-label="Gestión" className="mt-3 space-y-1">{GESTION.map(renderItem)}</nav>

        <p className="mt-5 px-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#5a759d]">Plataforma</p>
        <nav aria-label="Plataforma" className="mt-3 space-y-1">{PLATAFORMA.map(renderItem)}</nav>

        <p className="mt-5 px-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#5a759d]">Marketing</p>
        <nav aria-label="Marketing" className="mt-3 space-y-1 pb-3">{MARKETING.map(renderItem)}</nav>
      </div>

      <div className="space-y-1 border-t border-[#12315d] pt-3">
        <Link
          href="/super-admin/configuracion"
          className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition ${
            settingsActive ? "bg-[#153d72] text-white" : "text-[#a8bfdc] hover:bg-[#0f2c54] hover:text-white"
          }`}
        >
          <Settings className="h-4 w-4" strokeWidth={2} />
          <span>Configuración</span>
        </Link>

        <form action="/api/auth/logout" method="post">
          <button
            type="submit"
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-[#a8bfdc] transition hover:bg-[#0f2c54] hover:text-white"
          >
            <LogOut className="h-4 w-4" strokeWidth={2} />
            <span>Cerrar sesión</span>
          </button>
        </form>

        <div className="mt-2 flex items-center gap-2.5 rounded-lg px-2 py-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0b86b8] text-xs font-bold text-white">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{name}</p>
            <p className="truncate text-xs text-[#7ea1c8]">Super Admin</p>
          </div>
        </div>
      </div>
      </div>
    </aside>
  );
}
