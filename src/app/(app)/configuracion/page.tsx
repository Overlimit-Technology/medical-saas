import { redirect } from "next/navigation";
import { legacySettingHref } from "@/lib/settings/catalog";
import Settings from "@/presentation/settings/Settings";

export const metadata = { title: "Configuración · Zensya" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function ConfiguracionPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  // Enlaces antiguos (`?vista=`, `?ambito=`) guardados en marcadores, correos o avisos.
  const target = legacySettingHref({ vista: one(searchParams.vista), tab: one(searchParams.tab), ambito: one(searchParams.ambito) });
  if (target) redirect(target);
  return <Settings />;
}
