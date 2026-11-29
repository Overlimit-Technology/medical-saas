"use client";

import { useState } from "react";

export default function ReputationPanel({ initialUrl, canEdit, save }: {
  initialUrl: string | null;
  canEdit: boolean;
  save: (value: string) => Promise<{ url?: string | null; error?: string }>;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [draft, setDraft] = useState(initialUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const invitation = url && `Hola, gracias por visitarnos. Si quieres compartir cómo fue tu experiencia, puedes dejar una reseña aquí: ${url}`;

  return (
    <section className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
      <header>
        <h1 className="text-2xl font-semibold">Reputación</h1>
        <p className="text-sm opacity-80">Invita a tus pacientes a compartir su experiencia en Google.</p>
      </header>
      {canEdit && (
        <form className="space-y-3 rounded-2xl border border-current/10 p-4" onSubmit={async (event) => {
          event.preventDefault();
          setSaving(true);
          try {
            const result = await save(draft);
            if (result.error) setNotice(result.error);
            else {
              setUrl(result.url ?? null);
              setNotice("Enlace guardado.");
            }
          } catch {
            setNotice("No pudimos guardar el enlace. Inténtalo de nuevo.");
          } finally {
            setSaving(false);
          }
        }}>
          <label className="block text-sm" htmlFor="reviews-url">Enlace de reseñas de Google</label>
          <input id="reviews-url" type="url" className="w-full rounded-xl border bg-transparent p-2" value={draft}
            onChange={(event) => setDraft(event.target.value)} maxLength={2048} disabled={saving} />
          <button className="rounded-full border px-4 py-2 text-sm" disabled={saving}>Guardar enlace</button>
        </form>
      )}
      {invitation ? (
        <div className="space-y-3 rounded-2xl border border-current/10 p-4">
          <h2 className="font-semibold">Invitación de la sede</h2>
          <p>{invitation}</p>
          <button type="button" className="rounded-full border px-4 py-2 text-sm" onClick={async () => {
            try {
              await navigator.clipboard.writeText(invitation);
              setNotice("Invitación copiada.");
            } catch {
              setNotice("Puedes seleccionar y copiar el texto de la invitación.");
            }
          }}>Copiar invitación</button>
        </div>
      ) : <p>La sede aún no tiene un enlace de reseñas configurado.</p>}
      <p role="status">{notice}</p>
    </section>
  );
}
