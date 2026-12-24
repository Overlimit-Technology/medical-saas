import PortalSettings from "@/presentation/settings/pages/PortalSettings";
import { requireClinicSession } from "@/server/auth/requireSession";

export const metadata = { title: "Portal del paciente · Zensya" };
export const dynamic = "force-dynamic";

export default async function PortalPage() {
  const session = await requireClinicSession();
  return <PortalSettings canEdit={session.role === "ADMIN"} />;
}
