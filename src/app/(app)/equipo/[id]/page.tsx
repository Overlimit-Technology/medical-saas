import TeamSettings from "@/presentation/settings/pages/TeamSettings";
import { requireClinicSession } from "@/server/auth/requireSession";

export const metadata = { title: "Equipo · Zensya" };
export const dynamic = "force-dynamic";

/** Enlace directo a una persona: la misma lista, con su fila abierta. */
export default async function PersonPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await requireClinicSession();
  return <TeamSettings admin={session.role === "ADMIN" || session.isSuperAdmin === true} me={session.userId} openId={params.id} />;
}
