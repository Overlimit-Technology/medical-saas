"use client";

import { useState } from "react";

export default function SimulatedCheckout({ id, disabled }: { id: string; disabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const go = async (approve: boolean) => {
    setBusy(true);
    const res = await fetch(`/api/payments/simulado/${encodeURIComponent(id)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ approve }) });
    const j = (await res.json().catch(() => ({}))) as { next?: string };
    window.location.href = j.next ?? "/";
  };
  if (disabled) return <p className="text-sm text-slate-600">Este pago ya fue procesado.</p>;
  return (
    <div className="flex gap-3">
      <button type="button" disabled={busy} onClick={() => void go(true)} className="rounded-full bg-[#50C9D5] px-5 py-2.5 font-semibold text-slate-900 disabled:opacity-50">
        Aprobar pago
      </button>
      <button type="button" disabled={busy} onClick={() => void go(false)} className="rounded-full border border-slate-300 px-5 py-2.5 font-medium text-slate-700 disabled:opacity-50">
        Rechazar
      </button>
    </div>
  );
}
