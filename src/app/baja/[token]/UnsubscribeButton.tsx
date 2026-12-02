"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, MailX } from "lucide-react";

export default function UnsubscribeButton({ token, campaignToken, clinicName, alreadyOut }: { token: string; campaignToken?: string; clinicName: string; alreadyOut: boolean }) {
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">(alreadyOut ? "done" : "idle");

  const confirm = async () => {
    setState("saving");
    try {
      const res = await fetch("/api/public/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, r: campaignToken }),
      });
      const json = await res.json().catch(() => null);
      setState(res.ok && json?.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  };

  if (state === "done") {
    return (
      <>
        <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
        <h1 className="mt-3 text-xl font-semibold text-ink">Listo, ya no recibirás estos correos</h1>
        <p className="mt-2 text-[14px] text-ink-2">
          {clinicName} no te enviará más novedades ni promociones. Los avisos de tus citas siguen llegando igual.
        </p>
      </>
    );
  }

  return (
    <>
      <MailX className="mx-auto h-10 w-10 text-ink-3" />
      <h1 className="mt-3 text-xl font-semibold text-ink">¿Dejar de recibir correos de {clinicName}?</h1>
      <p className="mt-2 text-[14px] text-ink-2">Ya no te enviaremos eventos ni promociones. Los avisos de tus citas siguen llegando igual.</p>
      {state === "error" ? <p className="mt-3 rounded-xl bg-danger-soft px-4 py-2.5 text-[13px] text-danger">No pudimos darte de baja. Inténtalo de nuevo.</p> : null}
      <button
        type="button"
        onClick={() => void confirm()}
        disabled={state === "saving"}
        className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-6 text-[15px] font-semibold text-on-accent transition hover:brightness-95 disabled:opacity-60"
      >
        {state === "saving" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Dejar de recibir correos
      </button>
    </>
  );
}
