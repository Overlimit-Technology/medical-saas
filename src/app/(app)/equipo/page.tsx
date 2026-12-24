import TeamSettings from "@/presentation/settings/pages/TeamSettings";
import { requireClinicSession } from "@/server/auth/requireSession";

export const metadata = { title: "Equipo · Zensya" };
export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const session = await requireClinicSession();
  return <TeamSettings admin={session.role === "ADMIN" || session.isSuperAdmin === true} me={session.userId} />;
}
