import { redirect } from "next/navigation";
import { requireAuthSession } from "@/server/auth/requireSession";
import SubscriptionCollections from "@/presentation/superadmin/SubscriptionCollections";

export const metadata = { title: "Cobranza · Zensya" };
export const dynamic = "force-dynamic";

/** 3.5 · Cobranza de las suscripciones (solo super-admin). */
export default async function CobranzaPage() {
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) redirect("/inicio");
  return <SubscriptionCollections />;
}
