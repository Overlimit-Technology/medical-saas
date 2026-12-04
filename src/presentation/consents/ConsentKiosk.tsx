"use client";

import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import { usePrompt } from "@/presentation/ui";
import ConsentSigningFlow, { type ConsentPublicInfo } from "./ConsentSigningFlow";

/**
 * PA04 · «Firmar en tableta»: superposición de pantalla completa en el mismo equipo de recepción. No se cierra con Esc
 * ni tocando afuera; antes de firmar solo se sale con el PIN de quien la abrió (si tiene PIN).
 */
export default function ConsentKiosk({ requestId, token, onClose }: { requestId: string; token: string; onClose: (signed: boolean) => void }) {
  const [info, setInfo] = useState<ConsentPublicInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signed, setSigned] = useState(false);
  const prompt = usePrompt();

  useEffect(() => {
    void fetch(`/api/public/consents/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j?.ok ? setInfo(j) : setError(j?.error ?? "No se pudo abrir la firma.")))
      .catch(() => setError("No se pudo abrir la firma."));
  }, [token]);

  useEffect(() => {
    const block = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", block, true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", block, true);
      document.body.style.overflow = prev;
    };
  }, []);

  const exit = async () => {
    if (signed) return onClose(true);
    let pin: string | null = null;
    for (;;) {
      const res = await fetch(`/api/consent-requests/${requestId}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pin ? { pin } : {}) });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok) return onClose(false);
      if (json?.code !== "PIN_REQUIRED" && res.status !== 403) {
        setError(json?.error ?? "No se pudo salir.");
        return;
      }
      pin = await prompt({ title: "Salir de la firma", message: res.status === 403 ? json?.error : "Lo hace quien abrió la tableta: escribe tu PIN.", placeholder: "PIN", confirmLabel: "Salir" });
      if (!pin) return;
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Firma del consentimiento" className="fixed inset-0 z-[9000] overflow-y-auto bg-surface-2">
      <div className="mx-auto flex min-h-full max-w-2xl flex-col px-4 py-6">
        <div className="mb-4 flex justify-end">
          <button type="button" onClick={() => void exit()} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink-2 hover:border-ink-3">
            <LogOut className="h-3.5 w-3.5" aria-hidden /> {signed ? "Cerrar" : "Salir (equipo)"}
          </button>
        </div>
        <div className="rounded-3xl border border-line bg-surface p-6 shadow-sm sm:p-8">
          {error ? <p role="alert" className="mb-4 text-sm text-danger">{error}</p> : null}
          {info ? <ConsentSigningFlow token={token} info={info} onDone={() => setSigned(true)} /> : !error ? <p className="text-sm text-ink-3">Cargando…</p> : null}
        </div>
      </div>
    </div>
  );
}
