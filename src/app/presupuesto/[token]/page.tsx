import type { Metadata } from "next";
import { BudgetError, BudgetService } from "@/server/budgets/BudgetService";
import BudgetResponseFlow, { type BudgetPublicInfo } from "@/presentation/budgets/BudgetResponseFlow";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Presupuesto", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** GC08 · Página del enlace para revisar y aceptar un presupuesto desde el celular. */
export default async function BudgetLinkPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const token = decodeURIComponent(params.token);
  let info: BudgetPublicInfo | null = null;
  let error: string | null = null;
  try {
    info = await BudgetService.publicInfo(token);
  } catch (e) {
    error = e instanceof BudgetError ? e.message : "Este enlace no es válido.";
  }
  return (
    <div className="min-h-screen bg-surface-2">
      <main className="mx-auto flex min-h-screen max-w-xl items-start px-4 py-8 sm:items-center">
        <div className="w-full rounded-3xl border border-line bg-surface p-6 shadow-sm sm:p-8">
          {info ? <BudgetResponseFlow token={token} info={info} /> : <p className="text-center text-[15px] text-ink">{error}</p>}
        </div>
      </main>
    </div>
  );
}
