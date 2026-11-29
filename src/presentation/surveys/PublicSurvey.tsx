"use client";

import { useState } from "react";
import { ExternalLink, Frown, Laugh, Meh, Smile, SmilePlus } from "lucide-react";
import { Button, SuccessCheck, cn } from "@/presentation/ui";
import { SCORE_LABELS, SURVEY_COMMENT_MAX, type SurveyState } from "@/lib/surveys";

export type PublicSurveyData = {
  state: SurveyState;
  score: number | null;
  patientFirstName: string;
  doctorName: string;
  dateLabel: string;
  clinic: { name: string; logoUrl: string | null; brandColor: string | null; reviewUrl: string | null };
};

const FACES = [Frown, Meh, Smile, SmilePlus, Laugh];

function Shell({ clinic, children }: { clinic: PublicSurveyData["clinic"]; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 flex items-center justify-center gap-3">
        {clinic.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={clinic.logoUrl} alt="" className="h-10 w-10 rounded-xl object-cover" />
        ) : null}
        <p className="font-display text-lg font-semibold text-ink">{clinic.name}</p>
      </div>
      <section className="animate-rise rounded-3xl border border-line bg-surface p-6 shadow-sm sm:p-8">{children}</section>
      <p className="mt-6 text-center text-xs text-ink-3">Tu respuesta la lee solo el equipo de {clinic.name}. Encuesta hecha con Zensya.</p>
    </main>
  );
}

function ReviewInvite({ url }: { url: string | null }) {
  if (!url) return null;
  return (
    <div className="mt-6 rounded-2xl bg-surface-2 p-4 text-center">
      <p className="text-sm text-ink-2">Si quieres, también puedes contar tu experiencia en Google. Ayuda a otras personas a encontrarnos.</p>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-4 text-sm font-medium text-ink transition hover:border-accent"
      >
        Dejar una reseña <ExternalLink className="h-4 w-4" aria-hidden />
      </a>
    </div>
  );
}

/** Encuesta del paciente: una nota de 1 a 5 con caritas, un comentario opcional y listo. */
export default function PublicSurvey({ token, data }: { token: string; data: PublicSurveyData }) {
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<SurveyState | "thanks">(data.state);

  if (state === "expired") {
    return (
      <Shell clinic={data.clinic}>
        <h1 className="font-display text-xl font-semibold text-ink">Esta encuesta ya cerró</h1>
        <p className="mt-2 text-ink-2">Gracias de todas formas. Si quieres contarnos algo, escríbele directamente a {data.clinic.name}.</p>
      </Shell>
    );
  }

  if (state === "responded" || state === "thanks") {
    return (
      <Shell clinic={data.clinic}>
        <div className="flex flex-col items-center text-center">
          <SuccessCheck play={state === "thanks"} size={56} />
          <h1 className="mt-4 font-display text-xl font-semibold text-ink">¡Gracias{data.patientFirstName ? `, ${data.patientFirstName}` : ""}!</h1>
          <p className="mt-2 text-ink-2">
            {state === "thanks" ? "Recibimos tu respuesta. Nos sirve mucho para atenderte cada vez mejor." : "Esta encuesta ya fue respondida."}
          </p>
        </div>
        <ReviewInvite url={data.clinic.reviewUrl} />
      </Shell>
    );
  }

  const submit = async () => {
    if (!score) {
      setError("Elige una carita para contarnos cómo te fue.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/surveys/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score, comment: comment.trim() || undefined, website: website || undefined }),
      });
      const json = await res.json().catch(() => null);
      if (json?.code === "already_answered") return setState("responded");
      if (json?.code === "expired") return setState("expired");
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No pudimos guardar tu respuesta.");
      setState("thanks");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos guardar tu respuesta. Inténtalo de nuevo.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Shell clinic={data.clinic}>
      <h1 className="font-display text-xl font-semibold text-ink">
        {data.patientFirstName ? `Hola, ${data.patientFirstName}. ` : ""}¿Cómo fue tu atención?
      </h1>
      <p className="mt-1 text-sm text-ink-2">
        Con {data.doctorName}, el {data.dateLabel}.
      </p>

      <fieldset className="mt-6">
        <legend className="sr-only">Elige una nota de 1 a 5</legend>
        <div className="grid grid-cols-5 gap-2" role="radiogroup">
          {FACES.map((Face, i) => {
            const value = i + 1;
            const active = score === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={`${value} de 5: ${SCORE_LABELS[value]}`}
                onClick={() => {
                  setScore(value);
                  setError(null);
                }}
                className={cn(
                  "flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-2xl border text-ink-2 transition duration-200",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  active ? "scale-105 border-accent bg-accent-soft text-accent-strong motion-reduce:scale-100" : "border-line hover:border-accent hover:text-ink",
                )}
              >
                <Face className={cn("h-8 w-8 transition-transform duration-200", active && "animate-pop")} aria-hidden />
                <span className="text-[11px] leading-tight">{SCORE_LABELS[value]}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <label className="mt-6 block text-sm font-medium text-ink" htmlFor="survey-comment">
        ¿Algo que quieras contarnos? <span className="font-normal text-ink-3">(opcional)</span>
      </label>
      <textarea
        id="survey-comment"
        rows={3}
        maxLength={SURVEY_COMMENT_MAX}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        placeholder={score && score <= 2 ? "Cuéntanos qué pasó para poder mejorarlo." : "Lo que más te gustó o lo que podríamos mejorar."}
        className="mt-2 w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[15px] text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent"
      />
      <p className="mt-1 text-xs text-ink-3">No incluyas datos de salud ni de tu tratamiento.</p>

      {/* Campo trampa para robots (oculto para las personas). */}
      <input type="text" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" value={website} onChange={(e) => setWebsite(e.target.value)} />

      {error ? <p role="alert" className="mt-4 text-sm text-danger">{error}</p> : null}
      <Button className="mt-6" fullWidth size="lg" loading={sending} onClick={submit}>
        Enviar respuesta
      </Button>
    </Shell>
  );
}
