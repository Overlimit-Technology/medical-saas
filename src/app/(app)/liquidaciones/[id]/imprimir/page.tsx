import { notFound } from "next/navigation";
import { requireClinicSession } from "@/server/auth/requireSession";
import { liquidationDocument, PayrollError } from "@/server/professional-payouts/PayrollService";
import LiquidationPrint from "@/presentation/payroll/LiquidationPrint";

export const metadata = { title: "Liquidación · Zensya" };
export const dynamic = "force-dynamic";

/** GC03 · Liquidación aprobada para imprimir (Administración). */
export default async function LiquidacionImprimirPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await requireClinicSession();
  const doc = await liquidationDocument(session, params.id).catch((e) => {
    if (e instanceof PayrollError) return null;
    throw e;
  });
  if (!doc) notFound();
  return <LiquidationPrint doc={doc} back={{ href: "/liquidaciones", label: "Liquidaciones" }} />;
}
