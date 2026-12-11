import { CheckCircle2, CircleAlert, CircleX, Rocket } from "lucide-react";
import type { ReadinessGroup, ReadinessStatus } from "@/server/system/readiness";
import { Badge } from "./SuperAdminPrimitives";

const ICON: Record<ReadinessStatus, { Icon: typeof CheckCircle2; className: string; label: string }> = {
  ok: { Icon: CheckCircle2, className: "text-success", label: "Listo" },
  warn: { Icon: CircleAlert, className: "text-warning", label: "Revisar" },
  fail: { Icon: CircleX, className: "text-danger", label: "Falta" },
};

/** «Producción lista»: variables (solo nombres), clave clínica, feriados, IA y crons, con qué falta en cada uno. */
export default function ReadinessCard({ groups }: { groups: ReadinessGroup[] }) {
  const items = groups.flatMap((g) => g.items);
  const fail = items.filter((i) => i.status === "fail").length;
  const warn = items.filter((i) => i.status === "warn").length;
  return (
    <section className="rounded-xl border border-line bg-surface p-5 shadow-sm" aria-labelledby="produccion-lista">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Rocket className="mt-0.5 h-5 w-5 text-[#0e88ab]" aria-hidden />
          <div>
            <h2 id="produccion-lista" className="text-base font-semibold text-ink">
              Producción lista
            </h2>
            <p className="mt-1 max-w-[70ch] text-sm text-ink-2">
              Lo que la app necesita para funcionar completa. Las variables se muestran solo por nombre.
            </p>
          </div>
        </div>
        <Badge tone={fail ? "rose" : warn ? "amber" : "emerald"}>
          {fail ? `${fail} por resolver` : warn ? `${warn} por revisar` : "Todo listo"}
        </Badge>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {groups.map((g) => (
          <div key={g.key}>
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-3">{g.title}</h3>
            <ul className="mt-2 space-y-1.5">
              {g.items.map((item) => {
                const { Icon, className, label } = ICON[item.status];
                return (
                  <li key={item.key} className="flex items-start gap-2 text-sm">
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${className}`} aria-label={label} />
                    <span>
                      <span className="font-medium text-ink">{item.label}</span>
                      <span className="text-ink-2"> · {item.detail}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
