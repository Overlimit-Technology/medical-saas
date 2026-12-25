"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { isModuleActive } from "@/lib/navigation";
import { Button, MobileTabBar, SidePanel, cn } from "@/presentation/ui";
import SidebarContent from "./SidebarContent";
import GlobalSearch from "./GlobalSearch";
import { iconFor } from "./icons";
import { useShell } from "./useShell";

const COLLAPSE_KEY = "zs-sidebar-collapsed";

/**
 * Estructura base de la app (sesión 3): barra lateral en escritorio, barra inferior + "Más" en el celular
 * y buscador Ctrl/⌘ + K. Todo sale de src/lib/navigation.ts.
 */
export default function AppShell({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  const shell = useShell();
  const pathname = usePathname() ?? "";
  const [collapsed, setCollapsed] = useState(false);
  // Al atender, la pantalla es para la persona: el menú parte angosto. Abrirlo ahí no cambia cómo se ve en el resto.
  const inVisit = /^\/atenciones\/(?!firmada)[^/]+/.test(pathname);
  const [visitOpen, setVisitOpen] = useState(false);
  const narrow = inVisit ? !visitOpen : collapsed;
  const [more, setMore] = useState(false);
  const [search, setSearch] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {}
  }, []);
  useEffect(() => setMore(false), [pathname]);

  const toggleCollapsed = () => {
    if (inVisit) return setVisitOpen((v) => !v);
    setCollapsed((v) => {
      try {
        window.localStorage.setItem(COLLAPSE_KEY, v ? "0" : "1");
      } catch {}
      return !v;
    });
  };

  const tabs = shell.tabs.map((m) => ({
    href: m.href,
    label: m.key === "dictado" ? "Dictado" : m.key === "atenciones" ? "Atender" : m.label,
    icon: iconFor(m.icon),
    active: isModuleActive(m, pathname),
    count: m.counter ? shell.summary?.counters[m.counter] : undefined,
  }));
  const moreActive = !tabs.some((t) => t.active);

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-canvas text-ink">
      <aside
        className={cn(
          "hidden shrink-0 border-r border-line bg-surface transition-[width] duration-slow ease-out md:block",
          narrow ? "w-[76px]" : "w-[264px]",
        )}
      >
        <SidebarContent shell={shell} collapsed={narrow} onToggleCollapsed={toggleCollapsed} onOpenSearch={() => setSearch(true)} />
      </aside>

      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-28 pt-5 sm:px-6 md:px-8 md:pb-8 md:pt-8 xl:pr-20">
        {shell.profileError ? (
          <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
            No pudimos cargar tu menú. Tus datos están bien; puede ser la conexión.
            <Button size="sm" variant="secondary" onClick={() => void shell.retryProfile()}>Reintentar</Button>
          </div>
        ) : null}
        {children}
      </main>

      {aside}

      <MobileTabBar items={tabs} onMore={() => setMore(true)} moreActive={moreActive} />

      <SidePanel open={more} onClose={() => setMore(false)} title="Menú" width={360} modal>
        <div className="-m-5 h-[calc(100%+2.5rem)]">
          <SidebarContent
            shell={shell}
            onOpenSearch={() => {
              setMore(false);
              setSearch(true);
            }}
            onNavigate={() => setMore(false)}
          />
        </div>
      </SidePanel>

      <GlobalSearch shell={shell} open={search} onOpenChange={setSearch} />
    </div>
  );
}
