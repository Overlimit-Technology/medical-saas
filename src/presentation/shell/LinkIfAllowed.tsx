"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { canAccessRoute } from "@/lib/navigation";
import { useShellContext } from "./useShell";

/** Enlace a una pantalla que no todos los cargos abren. A quien no puede, le muestra `otherwise` en vez de llevarlo a «No tienes acceso». */
export function LinkIfAllowed({ href, className = "font-semibold text-accent-strong hover:underline", otherwise, children }: { href: string; className?: string; otherwise?: ReactNode; children: ReactNode }) {
  const ctx = useShellContext()?.ctx;
  if (ctx && canAccessRoute(href.split("?")[0], ctx) === false) return <>{otherwise ?? children}</>;
  return <Link href={href} className={className} onClick={(e) => e.stopPropagation()}>{children}</Link>;
}
