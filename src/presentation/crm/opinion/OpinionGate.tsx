"use client";

/**
 * Puerta de reseñas (D-186). Pantalla pública y sencilla: cinco estrellas; de 4 a 5 se ofrece la
 * reseña en Google, de 1 a 3 se pide un comentario que queda en privado para la clínica.
 */
import { useState } from "react";
import { Star } from "lucide-react";

export default function OpinionGate({ clave, clinicName, googleUrl }: { clave: string; clinicName: string | null; googleUrl: string | null }) {
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState("");
  const [step, setStep] = useState<"rate" | "public" | "private" | "thanks">("rate");
  const [googleLink, setGoogleLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!clinicName) {
    return <Frame><p className="text-[15px] text-slate-600">Este enlace ya no está disponible.</p></Frame>;
  }

  async function send(value: number, text: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/opinion/${encodeURIComponent(clave)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score: value, comment: text }),
      });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; googleUrl?: string | null } | null;
      if (!res.ok || !j?.ok) throw new Error(j?.error || "No pudimos enviar tu opinión. Inténtalo de nuevo.");
      if (value >= 4) {
        setGoogleLink(j.googleUrl ?? googleUrl);
        setStep("public");
      } else {
        setStep("thanks");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos enviar tu opinión.");
    } finally {
      setBusy(false);
    }
  }

  function pick(value: number) {
    setScore(value);
    setError(null);
    if (value >= 4) void send(value, "");
    else setStep("private");
  }

  return (
    <Frame>
      <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-accent-strong">{clinicName}</p>
      {step === "rate" || step === "private" ? (
        <>
          <h1 className="mt-2 font-display text-[22px] font-bold text-slate-900">¿Cómo fue tu experiencia?</h1>
          <div className="mt-4 flex gap-1.5" role="radiogroup" aria-label="Calificación de 1 a 5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={score === n}
                aria-label={`${n} de 5`}
                disabled={busy}
                onClick={() => pick(n)}
                className="grid h-12 w-12 place-items-center rounded-[12px] border border-slate-200 bg-white transition hover:border-accent"
              >
                <Star className={`h-6 w-6 ${n <= score ? "fill-accent text-accent" : "text-slate-300"}`} strokeWidth={1.8} />
              </button>
            ))}
          </div>
        </>
      ) : null}

      {step === "private" ? (
        <div className="mt-5 flex flex-col gap-3">
          <p className="text-[14px] text-slate-600">Lamentamos que no haya sido como esperabas. Cuéntanos qué pasó: solo lo lee la clínica.</p>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value.slice(0, 1000))}
            rows={4}
            className="w-full rounded-[14px] border border-slate-200 bg-white p-3 text-[14px] text-slate-800"
            placeholder="No escribas datos de salud, solo tu experiencia."
          />
          <button type="button" disabled={busy} onClick={() => send(score, comment)} className="h-11 rounded-full bg-accent-strong px-6 text-[14px] font-semibold text-white disabled:opacity-60">
            {busy ? "Enviando…" : "Enviar"}
          </button>
        </div>
      ) : null}

      {step === "public" ? (
        <div className="mt-4 flex flex-col gap-3">
          <h1 className="font-display text-[22px] font-bold text-slate-900">¡Gracias!</h1>
          <p className="text-[14px] text-slate-600">¿Nos dejas tu reseña en Google? Toma un minuto.</p>
          {googleLink ? (
            <a href={googleLink} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center justify-center rounded-full bg-accent-strong px-6 text-[14px] font-semibold text-white">
              Dejar reseña en Google
            </a>
          ) : (
            <p className="text-[13px] text-slate-500">Gracias por tu calificación.</p>
          )}
        </div>
      ) : null}

      {step === "thanks" ? (
        <div className="mt-4 flex flex-col gap-2">
          <h1 className="font-display text-[22px] font-bold text-slate-900">Gracias por contarnos</h1>
          <p className="text-[14px] text-slate-600">La administración de la clínica lo leerá para mejorar la atención.</p>
        </div>
      ) : null}

      {error ? <p role="alert" className="mt-3 text-[13px] text-red-700">{error}</p> : null}
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <section className="rounded-[20px] border border-slate-200/70 bg-white p-6 shadow-[0_18px_40px_-28px_rgba(13,27,42,.4)]">{children}</section>
    </main>
  );
}
