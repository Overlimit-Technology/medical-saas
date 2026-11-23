"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, Search } from "lucide-react";
import Sidebar from "@/presentation/common/Sidebar";
import PresenceTracker from "@/presentation/common/PresenceTracker";
import { SceneBackground, useAppearance } from "@/presentation/common/appearance";
import { Toaster } from "@/presentation/ui/toast";
import { MagneticButtons } from "@/presentation/ui/motion";
import NotificationsSidebar from "@/presentation/common/NotificationsSidebar";
import ZensyaLogo from "@/presentation/portal/ZensyaLogo";
import GlobalSearch from "@/presentation/shell/GlobalSearch";
import HeaderShortcuts from "@/presentation/shell/HeaderShortcuts";
import ClinicBrandTheme from "@/presentation/common/ClinicBrandTheme";
import { useShell } from "@/presentation/shell/useShell";
import { btnClass } from "@/presentation/ui/zs";

/**
 * Estructura de la app del equipo: fondo y menu de vidrio (diseño de jorge-rama) con el menu por
 * permisos, los contadores y el buscador de pacientes y citas del rediseño (src/lib/navigation.ts).
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const [navOpen, setNavOpen] = useState(false);
  const [search, setSearch] = useState(false);
  const [{ theme }] = useAppearance();
  const shell = useShell();
  const pathname = usePathname() ?? "";
  // El panel de avisos de la derecha solo se monta en pantallas muy anchas (antes se montaba siempre,
  // oculto con CSS, y seguía consultando el servidor).
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1536px)");
    const sync = () => setWide(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  return (
    <div className={`${theme === "liquido" ? "bg-white" : "zs-mesh"} relative isolate flex h-[100dvh] overflow-hidden text-slate-900`}>
      <SceneBackground />
      <Toaster />
      <MagneticButtons />
      <PresenceTracker />
      <ClinicBrandTheme />
      <Sidebar shell={shell} mobileOpen={navOpen} onMobileClose={() => setNavOpen(false)} onGlobalSearch={() => setSearch(true)} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Bajo 1024px el menu es un cajon: esta barra lo abre. */}
        <header className="zs-glass mx-3 mt-3 flex h-14 shrink-0 items-center gap-3 rounded-full px-3 lg:hidden">
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            className="zs-press grid h-10 w-10 place-items-center rounded-full border border-white/80 bg-white/80 text-slate-700 shadow-sm"
            aria-label="Abrir menú"
            aria-expanded={navOpen}
          >
            <Menu className="h-5 w-5" strokeWidth={1.8} />
          </button>
          <ZensyaLogo size={30} className="h-auto" />
          <span className="min-w-0 flex-1 truncate font-display text-[16px] font-bold tracking-[-0.3px] text-slate-900">{shell.activeClinic?.name ?? "Zensya"}</span>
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
        {/* Desde 1024px: accesos directos a Notificaciones y Cuenta en la esquina superior derecha. */}
        <header className="hidden shrink-0 items-center justify-end gap-3 px-10 pt-4 lg:flex">
          <HeaderShortcuts shell={shell} />
        </header>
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
      {/* El panel de notificaciones solo cabe en pantallas anchas (abajo se usa la página Notificaciones). Durante una atención se oculta para dejar el ancho a la ficha. */}
      {wide && !pathname.startsWith("/atenciones/") && (
        <div className="hidden 2xl:flex">
          <NotificationsSidebar />
        </div>
      )}
      <GlobalSearch shell={shell} open={search} onOpenChange={setSearch} />
    </div>
  );
}
