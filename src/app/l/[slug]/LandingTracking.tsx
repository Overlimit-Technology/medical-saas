"use client";

import { useEffect, type ReactNode } from "react";
import { trackPublic } from "@/presentation/events/track";

/** F-048 · Cuenta la visita a la landing (para medir campañas). */
export function LandingVisit({ slug, source }: { slug: string; source: string | null }) {
  useEffect(() => {
    trackPublic("landing", slug, "view", source);
  }, [slug, source]);
  return null;
}

/** Botón de la landing: lleva a su destino y cuenta el clic. */
export function LandingCta({ slug, source, href, className, external, children }: { slug: string; source: string | null; href: string; className: string; external: boolean; children: ReactNode }) {
  return (
    <a href={href} className={className} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} onClick={() => trackPublic("landing", slug, "cta", source)}>
      {children}
    </a>
  );
}
