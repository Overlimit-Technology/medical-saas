"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import type { LucideIcon } from "lucide-react";
import { Activity, BarChart3, KanbanSquare, MessageSquareText, Users2 } from "lucide-react";

import Leads from "./Leads";

const CrmDashboard = dynamic(() => import("./tabs/CrmDashboard"), { ssr: false });
const CrmActivities = dynamic(() => import("./tabs/CrmActivities"), { ssr: false });
const CrmContacts = dynamic(() => import("./tabs/CrmContacts"), { ssr: false });
const MessagingInbox = dynamic(() => import("@/presentation/messaging/MessagingInbox"), { ssr: false });

type CrmTab = "pipeline" | "inbox" | "dashboard" | "activities" | "contacts";

type TabMeta = {
  key: CrmTab;
  label: string;
  title: string;
  description: string;
  icon: LucideIcon;
};

const TABS: TabMeta[] = [
  { key: "pipeline", label: "Embudo", title: "Embudo", description: "Personas interesadas y en qué etapa están.", icon: KanbanSquare },
  { key: "inbox", label: "Conversaciones", title: "Conversaciones", description: "Chat unificado: WhatsApp, Instagram y Messenger en una sola bandeja.", icon: MessageSquareText },
  { key: "dashboard", label: "Resumen", title: "Resumen", description: "Cuántos llegan, cuántos se agendan y de dónde vienen.", icon: BarChart3 },
  { key: "activities", label: "Actividades", title: "Actividades", description: "Lo último que pasó con cada interesado.", icon: Activity },
  { key: "contacts", label: "Contactos", title: "Contactos", description: "Todos los interesados, con filtros.", icon: Users2 },
];

export default function Interesados() {
  const [activeTab, setActiveTab] = useState<CrmTab>("pipeline");
  const activeTabMeta = TABS.find((tab) => tab.key === activeTab) ?? TABS[0];

  return (
    <div className="flex h-[calc(100dvh-8.5rem)] min-h-[600px] flex-col gap-4 md:h-[calc(100dvh-6rem)]">
      {/* Encabezado: título de la pestaña y selector de pestañas en una sola franja */}
      <header className="flex shrink-0 flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-accent-strong">Interesados</p>
          <h1 className="mt-1 font-display text-[30px] font-bold leading-tight tracking-[-0.5px] text-ink">{activeTabMeta.title}</h1>
          <p className="mt-1 text-sm text-ink-2">{activeTabMeta.description}</p>
        </div>

        <nav role="tablist" aria-label="Secciones de Interesados" className="flex max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-surface-2/80 p-1 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)]">
          {TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition ${
                  isActive
                    ? "bg-surface text-ink shadow-[0_4px_14px_-6px_rgba(15,23,42,0.35)] ring-1 ring-line"
                    : "text-ink-2 hover:bg-surface/70 hover:text-ink"
                }`}
              >
                <Icon className={`h-4 w-4 ${isActive ? "text-accent-strong" : ""}`} strokeWidth={2} />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <section className="min-h-0 flex-1 overflow-hidden rounded-[26px] border border-line bg-surface shadow-[0_18px_40px_-34px_rgba(15,23,42,0.35)]">
        <div className="h-full min-h-0 overflow-hidden">{getActiveContent(activeTab)}</div>
      </section>
    </div>
  );
}

function getActiveContent(activeTab: CrmTab) {
  if (activeTab === "pipeline") return <Leads />;
  // La misma bandeja unificada de /mensajes, con alto fijo dentro del CRM.
  if (activeTab === "inbox") return <div className="h-full min-h-[560px]"><MessagingInbox /></div>;
  if (activeTab === "dashboard") return <CrmDashboard />;
  if (activeTab === "activities") return <CrmActivities />;
  return <CrmContacts />;
}
