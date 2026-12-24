import { notFound, redirect } from "next/navigation";
import { MOVED_SLUGS, isPanelSlug, settingForSlug } from "@/lib/settings/catalog";
import SettingPanel from "@/presentation/settings/SettingPanel";
import { requireClinicSession } from "@/server/auth/requireSession";

export function generateMetadata({ params }: { params: { ajuste: string } }) {
  return { title: isPanelSlug(params.ajuste) ? `${settingForSlug(params.ajuste).title} · Zensya` : "Configuración · Zensya" };
}

/** Un ajuste de la sede. Solo administración (el servidor vuelve a revisar cada cambio). */
export default async function AjustePage({ params }: { params: { ajuste: string } }) {
  const moved = MOVED_SLUGS[params.ajuste];
  if (moved) redirect(moved);
  if (!isPanelSlug(params.ajuste)) notFound();
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  return <SettingPanel slug={params.ajuste} />;
}
