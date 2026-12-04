"use client";

import { useRouter } from "next/navigation";
import PortalDocumentButton from "@/presentation/portal/PortalDocumentButton";
import { BudgetDetail, type PatientBudget } from "@/presentation/budgets/BudgetResponseFlow";

/** GC08 · Presupuestos publicados en el portal: el paciente los revisa y los acepta (todo o por etapas) o los rechaza. */
export default function PortalBudgets({ slug, items }: { slug: string; items: PatientBudget[] }) {
  const router = useRouter();
  if (!items.length) return null;
  return (
    <>
      {items.map((b) => (
        <article className="card" key={b.id} aria-label={`Presupuesto N.º ${b.number}`}>
          <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
            <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
              <span className={`st ${b.status === "SENT" ? "ok" : "off"}`} style={{ alignSelf: "flex-start" }}>
                {b.status === "SENT" ? "Por responder" : b.statusLabel}
              </span>
              <h2 style={{ font: "700 22px/1.2 var(--zs-font-display)", letterSpacing: "-.5px" }}>
                Presupuesto N.º {b.number} · {b.title}
              </h2>
            </div>
            {b.documentId ? <PortalDocumentButton src={`/api/portal/${slug}/documentos/emitidos/${b.documentId}`} title={`Presupuesto N.º ${b.number}`} isPdf /> : null}
          </div>
          <BudgetDetail
            budget={b}
            submit={async (body) => {
              const res = await fetch(`/api/portal/${slug}/presupuestos/${b.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
              const json = await res.json().catch(() => null);
              if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar tu respuesta.");
              router.refresh();
            }}
          />
        </article>
      ))}
    </>
  );
}
