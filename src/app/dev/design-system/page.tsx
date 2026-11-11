import type { Metadata } from "next";
import DesignSystemShowcase from "@/presentation/ui/showcase/DesignSystemShowcase";

export const metadata: Metadata = {
  title: "Sistema de diseño · Zensya",
  robots: { index: false, follow: false },
};

/** Vitrina interna del sistema de diseño. Solo datos de ejemplo, sin acceso a la base. */
export default function DesignSystemPage() {
  return <DesignSystemShowcase />;
}
