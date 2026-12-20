"use client";

import { useState } from "react";

/** 3.2 · Botón «Pagar» de una deuda: pide el enlace de pago y lleva al checkout de la clínica. */
export default function PortalPayButton({ slug, saleId }: { slug: string; saleId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${slug}/pagos/${encodeURIComponent(saleId)}`, { method: "POST" });
      const data = (await res.json()) as { ok: boolean; checkoutUrl?: string; error?: string };
      if (!data.ok || !data.checkoutUrl) throw new Error(data.error ?? "No pudimos abrir el pago.");
      window.location.href = data.checkoutUrl;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos abrir el pago.");
      setBusy(false);
    }
  };
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
      <button className="btn" type="button" disabled={busy} onClick={() => void pay()}>
        {busy ? "Abriendo…" : "Pagar"}
      </button>
      {error ? (
        <small role="alert" style={{ color: "var(--zs-err-text)" }}>
          {error}
        </small>
      ) : null}
    </span>
  );
}
