import { KeyRound } from "lucide-react";
import { Badge } from "./SuperAdminPrimitives";

export type ClinicalCryptoHealthView = {
  status: "ok" | "rotating" | "mismatch" | "missing" | "invalid";
  ok: boolean;
  message: string;
  previousKeys: number;
  checkedAt: string;
};

const LABEL: Record<ClinicalCryptoHealthView["status"], { label: string; tone: "emerald" | "amber" | "rose" }> = {
  ok: { label: "Funciona", tone: "emerald" },
  rotating: { label: "Rotación pendiente", tone: "amber" },
  mismatch: { label: "La clave no coincide", tone: "rose" },
  missing: { label: "Falta la clave", tone: "rose" },
  invalid: { label: "Clave inválida", tone: "rose" },
};

/** PS09 · Estado del cifrado de la ficha en la consola del super-admin (nada de la clave se muestra). */
export default function ClinicalCryptoCard({ health }: { health: ClinicalCryptoHealthView }) {
  const view = LABEL[health.status];
  return (
    <section className="rounded-xl border border-line bg-surface p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <KeyRound className="mt-0.5 h-5 w-5 text-[#0e88ab]" aria-hidden />
          <div>
            <h2 className="text-base font-semibold text-ink">Cifrado de la ficha clínica</h2>
            <p className="mt-1 max-w-[70ch] text-sm text-ink-2">{health.message}</p>
            <p className="mt-1 text-xs text-ink-3">
              Registro de control descifrado con CLINICAL_DATA_KEY
              {health.previousKeys > 0 ? ` (y ${health.previousKeys} clave${health.previousKeys === 1 ? "" : "s"} anterior${health.previousKeys === 1 ? "" : "es"} para leer)` : ""}. Chequeo: GET /api/health/clinical-crypto.
            </p>
          </div>
        </div>
        <Badge tone={view.tone}>{view.label}</Badge>
      </div>
    </section>
  );
}
