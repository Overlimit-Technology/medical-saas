import { redirect } from "next/navigation";
import FormsSettings from "@/presentation/settings/pages/FormsSettings";
import { requireClinicSession } from "@/server/auth/requireSession";

export const metadata = { title: "Fichas y documentos · Zensya" };
export const dynamic = "force-dynamic";

export default async function FormsPage() {
  const session = await requireClinicSession();
  const admin = session.role === "ADMIN" || session.isSuperAdmin === true;
  if (!admin && session.role !== "DOCTOR") redirect("/configuracion");
  return <FormsSettings admin={admin} me={session.userId} />;
}
