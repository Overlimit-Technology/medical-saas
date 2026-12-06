import { redirect } from "next/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import { canSeeReceivables } from "@/server/agreements/AgreementsService";
import AgreementsReport from "@/presentation/agreements/AgreementsReport";

export const metadata = { title: "Convenios · Reportes · Zensya" };
export const dynamic = "force-dynamic";

/** GC05 · Reportes › Convenios. Lo ve Administración o quien tiene Reportes; solo Administración marca facturas y pagos. */
export default async function ConveniosReportPage() {
  const session = await requireClinicSession();
  if (!canSeeReceivables(session)) redirect("/sin-acceso");
  return <AgreementsReport isAdmin={session.role === "ADMIN" || session.isSuperAdmin === true} />;
}
