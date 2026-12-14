"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PenLine } from "lucide-react";
import ConsentSigningFlow from "@/presentation/consents/ConsentSigningFlow";
import { SIGNER_RELATIONS } from "@/lib/consents/consentSigning";

type Pending = { id: string; title: string; expiresAt: string };

/** F-019 · Consentimientos que la clínica pidió firmar: se leen y firman aquí, sin el enlace. */
export default function PortalConsents({ slug, clinicName, pending }: { slug: string; clinicName: string; pending: Pending[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [signed, setSigned] = useState<string[]>([]);
  // Lo mostrado: los pendientes más los que se firmaron en esta visita (el refresco tras firmar ya no los trae, y
  // sin esto desaparecía el aviso «Consentimiento firmado»).
  const [items, setItems] = useState(pending);
  useEffect(() => {
    setItems((prev) => [...prev.filter((p) => signed.includes(p.id) && !pending.some((x) => x.id === p.id)), ...pending]);
  }, [pending, signed]);
  if (!items.length) return null;
  const until = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "long" }).format(new Date(iso));

  return (
    <div className="card" aria-label="Consentimientos por firmar">
      <h2 style={{ margin: "0 0 4px" }}>Por firmar</h2>
      <p className="small" style={{ marginBottom: 12 }}>
        La clínica te pidió firmar {items.length === 1 ? "este consentimiento" : "estos consentimientos"}. Léelo con calma antes de firmar.
      </p>
      <div className="rows">
        {items.map((c) => (
          <div key={c.id}>
            <div className="lrow">
              <span className="icon">
                <PenLine size={18} strokeWidth={1.8} />
              </span>
              <div>
                <b>{c.title}</b>
                <span className="small">{signed.includes(c.id) ? "Firmado" : `Puedes firmarlo hasta el ${until(c.expiresAt)}`}</span>
              </div>
              {signed.includes(c.id) ? (
                <span className="st ok">Firmado</span>
              ) : (
                <button className="btn sm" type="button" onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>
                  {open === c.id ? "Cerrar" : "Leer y firmar"}
                </button>
              )}
            </div>
            {open === c.id ? (
              <div style={{ padding: "8px 4px 16px" }}>
                <ConsentSigningFlow
                  portalUrl={`/api/portal/${slug}/consentimientos/${c.id}`}
                  info={{ clinicName, clinicLogo: null, title: c.title, verifyWith: "birthDate", expiresAt: c.expiresAt, relations: SIGNER_RELATIONS }}
                  onDone={() => {
                    setSigned((s) => [...s, c.id]);
                    // Actualiza el contador del menú y la lista de documentos (el PDF firmado queda archivado).
                    router.refresh();
                  }}
                />
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
