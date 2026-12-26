import { notFound, redirect } from "next/navigation";
import { MOVED_SLUGS, isPanelSlug, settingForSlug } from "@/lib/settings/catalog";
import SettingPanel from "@/presentation/settings/SettingPanel";
import { requireClinicSession } from "@/server/auth/requireSession";

export async function generateMetadata(props: { params: Promise<{ ajuste: string }> }) {
  const params = await props.params;
  return { title: isPanelSlug(params.ajuste) ? `${settingForSlug(params.ajuste).title} · Zensya` : "Configuración · Zensya" };
}

/** Un ajuste de la sede. Solo administración (el servidor vuelve a revisar cada cambio). */
export default async function AjustePage(props: { params: Promise<{ ajuste: string }> }) {
  const params = await props.params;
  const moved = MOVED_SLUGS[params.ajuste];
  if (moved) redirect(moved);
  if (!isPanelSlug(params.ajuste)) notFound();
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  return <SettingPanel slug={params.ajuste} />;
}
