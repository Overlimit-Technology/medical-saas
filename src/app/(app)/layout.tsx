"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, Search } from "lucide-react";
import Sidebar from "@/presentation/common/Sidebar";
import PresenceTracker from "@/presentation/common/PresenceTracker";
import { SceneBackground, useAppearance } from "@/presentation/common/appearance";
import { Toaster } from "@/presentation/ui/toast";
import { MagneticButtons } from "@/presentation/ui/motion";
import GlobalSearch from "@/presentation/shell/GlobalSearch";
import LowStockPanel from "@/presentation/inventory/LowStockPanel";
import HeaderShortcuts from "@/presentation/shell/HeaderShortcuts";
import ClinicBrandTheme, { ClinicMark } from "@/presentation/common/ClinicBrandTheme";
import SessionKeeper from "@/presentation/shell/SessionKeeper";
import { ShellContext, useShell } from "@/presentation/shell/useShell";
import { btnClass } from "@/presentation/ui/zs";
import { workspaceForPath } from "@/lib/navigation";
import SalaDock from "@/presentation/sala-kine/SalaDock";
import BillingBanner from "@/presentation/billing/BillingBanner";

/**
 * Estructura de la app del equipo: fondo y menu de vidrio (diseño de jorge-rama) con el menu por
 * permisos, los contadores y el buscador de pacientes y citas del rediseño (src/lib/navigation.ts).
 * El CRM (contactabilidad) es otro menú: se cambia con el interruptor Clínica · CRM del encabezado
 * del menú lateral, junto al cambio de sede.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const [navOpen, setNavOpen] = useState(false);
  const [search, setSearch] = useState(false);
  const [{ theme }] = useAppearance();
  const shell = useShell();
  const inCrm = workspaceForPath(usePathname() ?? "") === "crm";

  return (
    <ShellContext.Provider value={shell}>
    <div className={`${theme === "liquido" ? "bg-white" : "zs-mesh"} relative isolate flex h-[100dvh] overflow-clip text-slate-900`}>
      <SceneBackground />
      <Toaster />
      <MagneticButtons />
      <PresenceTracker />
      <SessionKeeper shell={shell} />
      <ClinicBrandTheme />
      <Sidebar shell={shell} mobileOpen={navOpen} onMobileClose={() => setNavOpen(false)} onGlobalSearch={() => setSearch(true)} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Bajo 1024px el menu es un cajon: esta barra lo abre. */}
        <header className="zs-glass mx-3 mt-3 flex h-14 shrink-0 items-center gap-2 rounded-full px-3 sm:gap-3 lg:hidden">
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            className="zs-press grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/80 bg-white/80 text-slate-700 shadow-sm"
            aria-label="Abrir menú"
            aria-expanded={navOpen}
          >
            <Menu className="h-5 w-5" strokeWidth={1.8} />
          </button>
          <span className="shrink-0 max-[400px]:hidden">
            <ClinicMark size={30} />
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="min-w-0 truncate font-display text-[16px] font-bold tracking-[-0.3px] text-slate-900">{shell.activeClinic?.name ?? "Zensya"}</span>
            {/* En el CRM, una marca discreta: el menú (cajón) es el del CRM. */}
            {inCrm ? <span className="shrink-0 rounded-full bg-accent-mist px-2 py-0.5 text-[11px] font-bold tracking-[0.04em] text-accent-strong">CRM</span> : null}
          </span>
          <button
            type="button"
            onClick={() => setSearch(true)}
            className="zs-press grid h-10 w-10 place-items-center rounded-full border border-white/80 bg-white/80 text-slate-700 shadow-sm"
            aria-label="Buscar pacientes y citas"
          >
            <Search className="h-5 w-5" strokeWidth={1.8} />
          </button>
          <HeaderShortcuts shell={shell} compact />
        </header>
        {/* Desde 1024px: a la derecha, la campana y Cuenta. */}
        <header className="hidden shrink-0 items-center justify-end gap-3 px-10 pt-4 lg:flex">
          <HeaderShortcuts shell={shell} />
        </header>
        <BillingBanner />
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-10 pb-16 pt-4 max-lg:px-6 max-sm:px-4 max-sm:pt-5">
          {shell.profileError ? (
            <div role="alert" className="zs-glass mb-4 flex flex-wrap items-center gap-3 rounded-[20px] px-4 py-3 text-sm text-[#8a5a0b]">
              No pudimos cargar tu menú. Tus datos están bien; puede ser la conexión.
              <button type="button" className={btnClass("quiet", "sm")} onClick={() => void shell.retryProfile()}>Reintentar</button>
            </div>
          ) : null}
          {children}
        </main>
      </div>
      <SalaDock ctx={shell.ctx} />
      <GlobalSearch shell={shell} open={search} onOpenChange={setSearch} />
      <LowStockPanel />
    </div>
    </ShellContext.Provider>
  );
}
