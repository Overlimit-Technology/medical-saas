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
  { key: "inbox", label: "Conversaciones", title: "Conversaciones", description: "Lo que escribieron por cada canal.", icon: MessageSquareText },
  { key: "dashboard", label: "Resumen", title: "Resumen", description: "Cuántos llegan, cuántos se agendan y de dónde vienen.", icon: BarChart3 },
  { key: "activities", label: "Actividades", title: "Actividades", description: "Lo último que pasó con cada interesado.", icon: Activity },
  { key: "contacts", label: "Contactos", title: "Contactos", description: "Todos los interesados, con filtros.", icon: Users2 },
];

export default function Interesados() {
  const [activeTab, setActiveTab] = useState<CrmTab>("pipeline");
  const activeTabMeta = TABS.find((tab) => tab.key === activeTab) ?? TABS[0];

  return (
    <div className="flex h-[calc(100dvh-8.5rem)] min-h-[560px] md:h-[calc(100dvh-4rem)]">
      <div className="min-w-0 flex-1">
        <div className="flex h-full min-h-0 flex-col gap-2.5">
          <section className="rounded-[24px] border border-line bg-surface shadow-[0_12px_32px_-28px_rgba(15,23,42,0.28)]">
            <div className="flex flex-col gap-3 px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-accent-soft px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-accent-strong">
                    Interesados
                  </span>
                  <span className="hidden text-[11px] text-ink-3 sm:inline">/</span>
                  <p className="text-[11px] text-ink-2">{activeTabMeta.description}</p>
                </div>
                <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                  {activeTabMeta.title}
                </h1>
              </div>

              <div className="flex flex-wrap gap-2">
                {TABS.map((tab) => {
                  const isActive = activeTab === tab.key;
                  const Icon = tab.icon;

                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveTab(tab.key)}
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition ${
                        isActive
                          ? "border-accent bg-accent text-on-accent shadow-sm"
                          : "border-line bg-surface-2 text-ink-2 hover:border-accent hover:bg-surface hover:text-accent-strong"
                      }`}
                    >
                      <Icon className="h-4 w-4" strokeWidth={2} />
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="min-h-0 flex-1 overflow-hidden rounded-[24px] border border-line bg-surface shadow-[0_18px_36px_-34px_rgba(15,23,42,0.3)]">
            <div className="h-full min-h-0 overflow-hidden">{getActiveContent(activeTab)}</div>
          </section>
        </div>
      </div>
    </div>
  );
}

function getActiveContent(activeTab: CrmTab) {
  if (activeTab === "pipeline") return <Leads />;
  // La misma bandeja unificada de /mensajes, con alto fijo dentro del CRM.
  if (activeTab === "inbox") return <div className="h-[78vh] min-h-[560px]"><MessagingInbox /></div>;
  if (activeTab === "dashboard") return <CrmDashboard />;
  if (activeTab === "activities") return <CrmActivities />;
  return <CrmContacts />;
}
