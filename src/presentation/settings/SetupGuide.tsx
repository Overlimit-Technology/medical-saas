"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Check, X } from "lucide-react";
import { setupSteps, type SetupFacts } from "@/lib/settings/setup";
import { zs } from "@/presentation/ui/zs";

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");
const KEY = (clinicId: string) => `zs-setup-guide-closed:${clinicId}`;

/**
 * Guía de inicio rápido. En el Inicio se puede cerrar; en Configuración sigue disponible hasta completarla.
 * No muestra nada mientras carga ni cuando está todo listo.
 */
export default function SetupGuide({ closable = false }: { closable?: boolean }) {
  const [data, setData] = useState<{ clinicId: string; facts: SetupFacts } | null>(null);
  const [closed, setClosed] = useState(false);
  /** En celular se ve solo el paso que sigue; si no, la guía tapa todo lo demás. */
  const [all, setAll] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/settings/summary", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive || !d?.summary?.setup) return;
        try {
          setClosed(localStorage.getItem(KEY(d.summary.clinicId)) === "1");
        } catch {
          /* sin almacenamiento: se muestra */
        }
        setData({ clinicId: d.summary.clinicId, facts: d.summary.setup });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!data || (closable && closed)) return null;
  const steps = setupSteps(data.facts);
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  const next = steps.find((s) => !s.done);

  const close = () => {
    try {
      localStorage.setItem(KEY(data.clinicId), "1");
    } catch {
      /* vale solo por esta visita */
    }
    setClosed(true);
  };

  return (
    <section className={cx(zs.card, "!py-5")} aria-labelledby="setup-guide">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="setup-guide" className="font-display text-[19px] font-bold tracking-[-0.3px] text-slate-900">Deja lista tu clínica</h2>
          <p className="text-[14px] text-slate-600">{done} de {steps.length} listos. Cada paso se marca solo.</p>
        </div>
        {closable ? (
          <button type="button" onClick={close} aria-label="Cerrar la guía" title="Cerrar. Queda al final de Configuración." className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900">
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        ) : null}
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label="Avance">
        <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="mt-3 grid gap-x-6 md:grid-cols-2">
        {steps.map((s) => (
          <li key={s.id} className={cx(!all && s.id !== next?.id && "max-md:hidden")}>
            {s.done ? (
              <span className="flex items-center gap-3 py-2 text-[14px] text-slate-500">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong"><Check className="h-3.5 w-3.5" strokeWidth={2.6} /></span>
                <span className="line-through decoration-slate-300">{s.title}</span>
                <span className="sr-only">listo</span>
              </span>
            ) : (
              <Link href={s.href} className="group -mx-2 flex items-center gap-3 rounded-2xl px-2 py-2 outline-none transition-colors hover:bg-accent/[0.06] focus-visible:ring-2 focus-visible:ring-accent/50">
                <span className={cx("h-6 w-6 shrink-0 rounded-full border-2", s.id === next?.id ? "border-accent" : "border-slate-300")} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <b className="block text-[15px] font-semibold text-slate-900">{s.title}</b>
                  <span className="block text-[14px] text-slate-600">{s.why}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5" strokeWidth={1.8} />
              </Link>
            )}
          </li>
        ))}
      </ol>
      {steps.length > 1 ? (
        <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className="mt-1 inline-flex min-h-[44px] items-center text-[14px] font-semibold text-accent-strong md:hidden">
          {all ? "Ver solo el que sigue" : `Ver los ${steps.length} pasos`}
        </button>
      ) : null}
    </section>
  );
}
