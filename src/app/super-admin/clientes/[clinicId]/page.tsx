import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import ClientProfile from "@/presentation/superadmin/gestion/ClientProfile";
import { isClientTab } from "@/presentation/superadmin/gestion/labels";
import { requireAuthSession } from "@/server/auth/requireSession";

export const dynamic = "force-dynamic";

// Ficha del cliente con sus seis pestanas (?tab=resumen|pagos|ia|usuarios|modulos|actividad).
export default async function SuperAdminClienteFichaPage({
  params,
  searchParams,
}: {
  params: { clinicId: string };
  searchParams: { tab?: string };
}) {
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) {
    redirect("/inicio");
  }

  const clinic = await prisma.clinic.findUnique({ where: { id: params.clinicId }, select: { id: true } });
  if (!clinic) notFound();

  const tab = isClientTab(searchParams.tab) ? searchParams.tab : "resumen";
  return <ClientProfile key={clinic.id} clinicId={clinic.id} initialTab={tab} />;
}
