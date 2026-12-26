import { redirect } from "next/navigation";
import { requireAuthSession } from "@/server/auth/requireSession";
import { DetalleTest } from "@/presentation/superadmin/marketing/Experimentos";

export default async function Page(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) {
    redirect("/inicio");
  }
  return <DetalleTest id={params.id} />;
}
