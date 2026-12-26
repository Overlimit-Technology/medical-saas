import { notFound } from "next/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import { liquidationDocument, PayrollError } from "@/server/professional-payouts/PayrollService";
import LiquidationPrint from "@/presentation/payroll/LiquidationPrint";

export const metadata = { title: "Mi liquidación · Zensya" };
export const dynamic = "force-dynamic";

/** GC03 · El profesional ve e imprime su liquidación aprobada. */
export default async function MiLiquidacionPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await requireClinicSession();
  const doc = await liquidationDocument(session, params.id).catch((e) => {
    if (e instanceof PayrollError) return null;
    throw e;
  });
  if (!doc) notFound();
  return <LiquidationPrint doc={doc} back={{ href: "/mis-boletas", label: "Mis boletas" }} />;
}
