"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Loader2, Lock, ShieldCheck } from "lucide-react";
import { CARE_REASONS, NOT_IN_CARE, type CareReasonKey } from "@/lib/clinical/careReasons";
import { CLINICAL_LOCKED_EVENT } from "@/data/consultations/ConsultationsRepository";
import ClinicalLock from "@/presentation/clinical/ClinicalLock";
import { ErrorState, SkeletonRows } from "@/presentation/ui";

export type CareItem = { allowed: boolean; via: "care" | "reason" | null; reason: string | null; until: string | null };
export type Care = {
  status: "loading" | "ready" | "error";
  item: CareItem | null;
  allowed: boolean;
  reload: () => void;
  /** Abre la ficha con un motivo. Devuelve el error para mostrarlo, o null. */
  open: (reason: CareReasonKey) => Promise<string | null>;
};

/** Se abrió una ficha con motivo: las demás partes de la pantalla se actualizan solas. */
const CARE_OPENED_EVENT = "zensya:care-opened";

export { NOT_IN_CARE };

export function useCare(patientId: string, enabled = true): Care {
  const [state, setState] = useState<{ status: Care["status"]; item: CareItem | null }>({ status: "loading", item: null });

  const load = useCallback(async () => {
    const res = await fetch(`/api/patients/${patientId}/care`, { cache: "no-store" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    setState(res?.ok && json?.ok ? { status: "ready", item: json.item } : { status: "error", item: null });
  }, [patientId]);

  useEffect(() => {
    if (!enabled) return;
    void load();
    const onOpened = (e: Event) => {
      if ((e as CustomEvent<string>).detail === patientId) void load();
    };
    window.addEventListener(CARE_OPENED_EVENT, onOpened);
    return () => window.removeEventListener(CARE_OPENED_EVENT, onOpened);
  }, [enabled, load, patientId]);

  const open = useCallback(
    async (reason: CareReasonKey) => {
      const res = await fetch(`/api/patients/${patientId}/care`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) }).catch(() => null);
      const json = await res?.json().catch(() => null);
      if (res?.status === 423) window.dispatchEvent(new CustomEvent(CLINICAL_LOCKED_EVENT, { detail: { code: json?.code } }));
      if (!res?.ok || !json?.ok) return (json?.error as string | undefined) ?? "No se pudo abrir la ficha. Prueba de nuevo.";
      window.dispatchEvent(new CustomEvent(CARE_OPENED_EVENT, { detail: patientId }));
      return null;
    },
    [patientId],
  );

  return { ...state, allowed: state.item?.allowed === true, reload: () => void load(), open };
}

/** Los motivos, a un toque. No se escribe nada: así nadie deja datos clínicos en un registro de accesos. */
export function CareReasons({ name, onPick, what = "su ficha" }: { name?: string; onPick: Care["open"]; what?: string }) {
  const [busy, setBusy] = useState<CareReasonKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async (key: CareReasonKey) => {
    setBusy(key);
    setError(null);
    const problem = await onPick(key);
    // Si salió bien, la pantalla cambia sola: se deja girando para que nadie toque dos veces.
    if (problem) {
      setError(problem);
      setBusy(null);
    }
  };

  return (
    <section aria-label="Motivo para abrir la ficha" className="mx-auto flex w-full max-w-xl flex-col gap-4 py-2">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-strong">
          <Lock className="h-5 w-5" aria-hidden />
        </span>
        <div>
          <h2 className="font-display text-lg font-bold text-ink">No atiendes a {name || "esta persona"}</h2>
          <p className="mt-0.5 text-sm text-ink-2">Para abrir {what}, elige por qué. Queda registrado con tu nombre y se le avisa a quien la atiende.</p>
        </div>
      </div>
      <ul className="flex flex-col gap-2">
        {CARE_REASONS.map((r) => (
          <li key={r.key}>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void pick(r.key)}
              className="flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2.5 text-left transition-colors hover:border-accent hover:bg-accent-soft/40 disabled:opacity-60"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-ink">{r.label}</span>
                <span className="block text-sm text-ink-2">{r.hint}</span>
              </span>
              {busy === r.key ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent-strong" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" aria-hidden />}
            </button>
          </li>
        ))}
      </ul>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </section>
  );
}

/** Para pantallas de una sola atención, que saben a quién atiende recién cuando el servidor responde. */
export function OpenWithReason({ patientId, onOpened }: { patientId: string; onOpened: () => void }) {
  const { open } = useCare(patientId, false);
  return (
    <div className="mx-auto max-w-xl rounded-3xl border border-line bg-surface p-6 shadow-sm">
      <CareReasons
        what="esta atención"
        onPick={async (reason) => {
          const problem = await open(reason);
          if (!problem) onOpened();
          return problem;
        }}
      />
    </div>
  );
}

/** Recuerda con qué motivo se abrió y hasta qué hora vale. */
export function CareBanner({ item }: { item: CareItem | null }) {
  if (item?.via !== "reason" || !item.until) return null;
  const inChile = (options: Intl.DateTimeFormatOptions, at: Date) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", ...options }).format(at);
  const end = new Date(item.until);
  const time = inChile({ hour: "2-digit", minute: "2-digit", hour12: false }, end);
  const until = inChile({ dateStyle: "short" }, end) === inChile({ dateStyle: "short" }, new Date()) ? `las ${time}` : `mañana a las ${time}`;
  return (
    <p className="mb-4 flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">
      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
      <span>
        Abriste esta ficha por: {item.reason}. Queda abierta para ti hasta {until}.
      </span>
    </p>
  );
}

/**
 * Puerta de lo clínico: pide el PIN si la clínica lo usa y, a quien no atiende a la persona, un motivo.
 * Dentro de una pantalla que ya tiene candado no lo repite.
 */
export default function CareGate({ patientId, name, what, children }: { patientId: string; name?: string; what?: string; children: React.ReactNode }) {
  const care = useCare(patientId);
  return (
    <ClinicalLock inline>
      {care.status === "loading" ? (
        <SkeletonRows rows={3} label="Abriendo la ficha" />
      ) : care.status === "error" ? (
        <ErrorState compact title="No pudimos abrir la ficha" onRetry={care.reload} />
      ) : care.allowed ? (
        <>
          <CareBanner item={care.item} />
          {children}
        </>
      ) : (
        <CareReasons name={name} what={what} onPick={care.open} />
      )}
    </ClinicalLock>
  );
}
