"use client";

import { useEffect, useState } from "react";

type Prefs = { whatsapp: boolean; email: boolean; surveys: boolean; marketing: boolean };

const ROWS: Array<{ key: keyof Prefs; title: string; text: string }> = [
  { key: "whatsapp", title: "Avisos por WhatsApp", text: "Recordatorios y cambios de tus horas, documentos y pagos." },
  { key: "email", title: "Avisos por correo", text: "Recordatorios y documentos. La confirmación de una hora que reservas te llega siempre." },
  { key: "surveys", title: "Encuestas de satisfacción", text: "Una pregunta corta después de tu atención." },
  { key: "marketing", title: "Novedades y promociones", text: "Publicidad de la clínica. Es opcional y aparte de tus avisos." },
];

/** 2.6 · Sección «Mis avisos» del portal: cada aviso se apaga o enciende por separado. */
export default function PortalNotices({ slug }: { slug: string }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [status, setStatus] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState<keyof Prefs | null>(null);
  const api = `/api/portal/${encodeURIComponent(slug)}/avisos`;

  useEffect(() => {
    fetch(api, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok: boolean; preferences?: Prefs; error?: string }) => (j.ok && j.preferences ? setPrefs(j.preferences) : setStatus({ tone: "err", text: j.error ?? "No pudimos cargar tus avisos." })))
      .catch(() => setStatus({ tone: "err", text: "No pudimos cargar tus avisos." }));
  }, [api]);

  const change = async (key: keyof Prefs, value: boolean) => {
    setSaving(key);
    setStatus(null);
    try {
      const res = await fetch(api, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ [key]: value }) });
      const j = (await res.json()) as { ok: boolean; preferences?: Prefs; error?: string };
      if (!j.ok || !j.preferences) throw new Error(j.error ?? "No pudimos guardar tus avisos.");
      setPrefs(j.preferences);
      setStatus({ tone: "ok", text: "Listo, guardamos tu preferencia." });
    } catch (error) {
      setStatus({ tone: "err", text: error instanceof Error ? error.message : "No pudimos guardar tus avisos." });
    } finally {
      setSaving(null);
    }
  };

  return (
    <section className="card" aria-labelledby="mis-avisos">
      <h2 id="mis-avisos" style={{ font: "700 20px/1.25 var(--zs-font-display)" }}>
        Mis avisos
      </h2>
      <p className="small">Elige qué avisos quieres recibir. Puedes cambiarlo cuando quieras.</p>
      {prefs ? (
        <ul style={{ listStyle: "none", margin: "12px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          {ROWS.map((row) => (
            <li key={row.key}>
              <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
                <input type="checkbox" checked={prefs[row.key]} disabled={saving !== null} onChange={(e) => void change(row.key, e.target.checked)} style={{ marginTop: 3, width: 18, height: 18 }} />
                <span>
                  <b>{row.title}</b>
                  <span className="small" style={{ display: "block" }}>
                    {row.text}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {status ? (
        <p className="small" role={status.tone === "err" ? "alert" : "status"} style={{ color: status.tone === "err" ? "var(--zs-err-text)" : "var(--zs-accent-text)" }}>
          {status.text}
        </p>
      ) : null}
    </section>
  );
}
