"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import { ChevronLeft } from "lucide-react";
import { settingForSlug, type PanelSlug } from "@/lib/settings/catalog";
import { Loading, PageHead, View } from "@/presentation/ui/zs";

const loading = () => <Loading shape="form" />;

/** Un ajuste, una pantalla: así cada uno abre directo desde Configuración, sin pestañas de por medio. */
const PANELS: Record<PanelSlug, ComponentType> = {
  reserva: dynamic(() => import("./tabs/BookingTab"), { loading }),
  sobrecupos: dynamic(() => import("./tabs/OverbookingTab"), { loading }),
  "ia-ficha": dynamic(() => import("./tabs/ClinicalAiTab"), { loading }),
  conexiones: dynamic(() => import("./panels/ConnectionsPanel"), { loading }),
  avisos: dynamic(() => import("./tabs/EmailTab"), { loading }),
  "avisos-whatsapp": dynamic(() => import("./tabs/MessagingTab"), { loading }),
  respuestas: dynamic(() => import("./panels/RepliesPanel"), { loading }),
  "envios-masivos": dynamic(() => import("./tabs/MassMessagingTab"), { loading }),
  "permiso-mensajes": dynamic(() => import("./tabs/ConsentTab"), { loading }),
  "horario-sin-mensajes": dynamic(() => import("./panels/QuietHoursPanel"), { loading }),
  asistente: dynamic(() => import("./panels/AssistantPanel"), { loading }),
  incidentes: dynamic(() => import("./panels/IncidentsPanel"), { loading }),
  etapas: dynamic(() => import("./panels/StagesPanel"), { loading }),
  "datos-contacto": dynamic(() => import("./panels/ContactDataPanel"), { loading }),
  "formularios-anuncios": dynamic(() => import("@/presentation/crm/ajustes/LeadAdsSettings"), { loading }),
  "computador-compartido": dynamic(() => import("./tabs/SharedSessionsTab"), { loading }),
  "dos-pasos": dynamic(() => import("./tabs/TwoFactorPolicyCard"), { loading }),
};

export default function SettingPanel({ slug }: { slug: PanelSlug }) {
  const def = settingForSlug(slug);
  const Panel = PANELS[slug];
  return (
    <View label={def.title}>
      <PageHead
        back={
          <Link href="/configuracion" aria-label="Volver a Configuración" className="mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-accent">
            <ChevronLeft className="h-5 w-5" strokeWidth={1.8} />
          </Link>
        }
        tag={def.group}
        title={def.title}
        lead={def.description}
      />
      <Panel />
    </View>
  );
}
