import { redirect } from "next/navigation";
import { requireAuthSession } from "@/server/auth/requireSession";
import { DetalleCampana } from "@/presentation/superadmin/marketing/Campanas";

export default async function Page(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) {
    redirect("/inicio");
  }
  return <DetalleCampana id={params.id} />;
}
