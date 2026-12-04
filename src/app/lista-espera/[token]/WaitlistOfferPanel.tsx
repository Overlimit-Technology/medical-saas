"use client";

import { useState } from "react";
import { CalendarCheck2, CalendarClock, Loader2, Phone } from "lucide-react";

const TZ = "America/Santiago";
const longLabel = (iso: string) => {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("es-CL", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(d).replace(",", "");
  const time = new Intl.DateTimeFormat("es-CL", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  const s = `${day} a las ${time}`;
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const timeLabel = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

type Offer = {
  state: string;
  clinic: { name: string; phone: string | null; address: string | null };
  patientFirstName: string;
  doctorName: string;
  startAt: string;
  endAt: string;
  expiresAt: string;
};

const CLOSED: Record<string, string> = {
  taken: "Otra persona tomó esta hora antes. Sigues en la lista de espera y te avisaremos si se libera otra.",
  expired: "Esta oferta ya venció. Sigues en la lista de espera y te avisaremos si se libera otra hora.",
  declined: "Le avisamos a la sede que esta hora no te sirve. Sigues en la lista de espera.",
};

export default function WaitlistOfferPanel({ token, offer }: { token: string; offer: Offer }) {
  const [state, setState] = useState(offer.state);
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const respond = async (action: "accept" | "decline") => {
    setBusy(action);
    setError(null);
    try {
      const res = await fetch(`/api/public/waitlist/offers/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) {
        // Si otra persona la tomó o venció, se muestra el estado final en vez de un error suelto.
        if (res.status === 409) setState(/tomada/i.test(j?.error ?? "") ? "taken" : "expired");
        throw new Error(j?.error ?? "No se pudo guardar tu respuesta.");
      }
      setState(j.state);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar tu respuesta.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <p className="text-sm font-medium text-ink-2">{offer.clinic.name}</p>
      <h1 className="mt-1 text-xl font-semibold text-ink">
        {state === "accepted" ? `¡Listo${offer.patientFirstName ? `, ${offer.patientFirstName}` : ""}! La hora es tuya` : `Hola${offer.patientFirstName ? ` ${offer.patientFirstName}` : ""}, se liberó una hora`}
      </h1>

      <div className="mt-4 rounded-2xl border border-line bg-surface-2 p-4">
        <p className="flex items-center gap-2 text-[15px] font-semibold text-ink">
          {state === "accepted" ? <CalendarCheck2 size={17} aria-hidden /> : <CalendarClock size={17} aria-hidden />}
          {longLabel(offer.startAt)}
        </p>
        <p className="mt-1 text-sm text-ink-2">Con {offer.doctorName}</p>
        {offer.clinic.address ? <p className="mt-1 text-sm text-ink-2">{offer.clinic.address}</p> : null}
      </div>

      {state === "open" ? (
        <>
          <p className="mt-4 text-sm text-ink-2">
            Le ofrecimos esta hora a pocas personas de la lista: la primera que la tome se la queda. La oferta vale hasta las {timeLabel(offer.expiresAt)}.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => void respond("accept")}
              disabled={busy !== null}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy === "accept" ? <Loader2 size={15} className="animate-spin" aria-hidden /> : null} Tomar esta hora
            </button>
            <button
              type="button"
              onClick={() => void respond("decline")}
              disabled={busy !== null}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-white px-4 py-2.5 text-sm font-medium text-ink disabled:opacity-60"
            >
              {busy === "decline" ? <Loader2 size={15} className="animate-spin" aria-hidden /> : null} No me sirve
            </button>
          </div>
        </>
      ) : state === "accepted" ? (
        <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Tu cita quedó confirmada. Te esperamos.</p>
      ) : (
        <p className="mt-4 rounded-lg bg-surface-2 px-3 py-2 text-sm text-ink">{CLOSED[state] ?? CLOSED.expired}</p>
      )}

      {error && state === "open" ? (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {error}
        </p>
      ) : null}

      {offer.clinic.phone ? (
        <a href={`tel:${offer.clinic.phone}`} className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-ink-2 underline">
          <Phone size={14} aria-hidden /> ¿Dudas? Llama a la sede
        </a>
      ) : null}
    </div>
  );
}
