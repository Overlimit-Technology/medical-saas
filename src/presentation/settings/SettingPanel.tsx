"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { PanelSlug } from "@/lib/settings/catalog";
import { Loading } from "@/presentation/ui/zs";

const loading = () => <Loading shape="form" />;

/** Un ajuste, una página: cada una dibuja su propio encabezado con `SettingPage` (ver `kit.tsx`). */
const PANELS: Record<PanelSlug, ComponentType> = {
  reserva: dynamic(() => import("./pages/BookingSettings"), { loading }),
  cancelaciones: dynamic(() => import("./pages/ChangesSettings"), { loading }),
  "ia-ficha": dynamic(() => import("./pages/ClinicalAiSettings"), { loading }),
  incidentes: dynamic(() => import("./pages/IncidentsSettings"), { loading }),
  conexiones: dynamic(() => import("./channels/ChannelsSettings"), { loading }),
  avisos: dynamic(() => import("./notices/NoticesSettings"), { loading }),
  respuestas: dynamic(() => import("./pages/RepliesSettings"), { loading }),
  promociones: dynamic(() => import("./pages/PromotionsSettings"), { loading }),
  asistente: dynamic(() => import("./pages/AssistantSettings"), { loading }),
  etapas: dynamic(() => import("./pages/StagesSettings"), { loading }),
  "datos-contacto": dynamic(() => import("./pages/ContactDataSettings"), { loading }),
  "formularios-anuncios": dynamic(() => import("./pages/AdFormsSettings"), { loading }),
  seguridad: dynamic(() => import("./pages/SecuritySettings"), { loading }),
};

export default function SettingPanel({ slug }: { slug: PanelSlug }) {
  const Panel = PANELS[slug];
  return <Panel />;
}
