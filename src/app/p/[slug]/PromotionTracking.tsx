"use client";

import { useEffect, type ReactNode } from "react";
import { trackPublic } from "@/presentation/events/track";

/** Cuenta la visita a la página de la promoción (para medir campañas). */
export function PromotionView({ slug, source }: { slug: string; source: string | null }) {
  useEffect(() => {
    trackPublic("promotion", slug, "view", source);
  }, [slug, source]);
  return null;
}

/** El botón de la promoción: además de llevar a reservar, cuenta el clic. */
export function PromotionCta({ slug, source, href, className, children }: { slug: string; source: string | null; href: string; className: string; children: ReactNode }) {
  return (
    <a href={href} className={className} onClick={() => trackPublic("promotion", slug, "cta", source)}>
      {children}
    </a>
  );
}
