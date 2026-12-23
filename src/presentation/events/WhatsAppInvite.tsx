"use client";

import { useState } from "react";
import { Check, Loader2, MessageCircle } from "lucide-react";
import { btnClass, zs } from "@/presentation/ui/zs";

type Person = { id: string; name: string; phone: string; score: number; reasons: string[] };
const PAGE = 20;

/**
 * A quién escribirle por WhatsApp, uno por uno: primero quienes más probablemente quieran ir, con el motivo a la vista.
 * Abre la conversación con el mensaje escrito; lo envía la persona. Solo pacientes que aceptaron publicidad.
 */
export default function WhatsAppInvite({ param, message }: { param: string; message: string }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [state, setState] = useState<"closed" | "loading" | "open">("closed");
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [opened, setOpened] = useState<string[]>([]);

  const load = async () => {
    setState("loading");
    setError(null);
    const j = await fetch(`/api/mass-sends/audience?${param}&canal=whatsapp`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (!j?.ok) {
      setState("closed");
      return setError(j?.error ?? "No se pudo cargar la lista. Prueba de nuevo.");
    }
    setPeople(j.items);
    setState("open");
  };

  const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const list = (people ?? []).filter((p) => plain(p.name).includes(plain(q.trim())));
  const likely = (people ?? []).filter((p) => p.score > 0).length;

  return (
    <div className="mt-5 rounded-2xl border border-white/80 bg-white/60 p-4">
      <p className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
        <MessageCircle className="h-4 w-4 text-accent-strong" aria-hidden /> Escribirles por WhatsApp
      </p>
      {state !== "open" ? (
        <>
          <p className="mt-1 text-[13px] leading-relaxed text-slate-600">Te mostramos primero a quienes más probablemente quieran ir, y por qué.</p>
          <button type="button" onClick={() => void load()} disabled={state === "loading"} className={btnClass("primary", "sm", "mt-3")}>
            {state === "loading" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Ver a quién invitar
          </button>
          {error ? <p role="alert" className="mt-2 text-[13px] text-rose-700">{error}</p> : null}
        </>
      ) : !people?.length ? (
        <p className="mt-1 text-[13px] leading-relaxed text-slate-600">Todavía no hay pacientes con celular que hayan aceptado recibir novedades. Se les pregunta al crear la ficha, al reservar y en el portal.</p>
      ) : (
        <>
          <p className="mt-1 text-[13px] leading-relaxed text-slate-600">
            {likely ? `${likely} con más probabilidad de ir, arriba.` : "Todavía no hay datos para saber a quién le interesa más: van por orden alfabético."} «Escribir» abre la conversación con el mensaje listo; tú lo envías.
          </p>
          <input value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} placeholder="Buscar por nombre" aria-label="Buscar paciente" className={`${zs.input} mt-3`} />
          <ul className="mt-2 max-h-[280px] space-y-1 overflow-y-auto">
            {list.slice(0, shown).map((p) => (
              <li key={p.id} className="flex items-center gap-3 rounded-xl bg-white/70 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-semibold text-slate-900">{p.name}</span>
                  {p.reasons.length ? <span className="block text-[12px] text-accent-strong">{p.reasons.join(" · ")}</span> : null}
                </span>
                <a
                  href={`https://wa.me/${p.phone.replace("+", "")}?text=${encodeURIComponent(message)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpened((o) => [...o, p.id])}
                  aria-label={`Escribir a ${p.name} por WhatsApp`}
                  className={btnClass(opened.includes(p.id) ? "quiet" : "ghost", "sm", "shrink-0")}
                >
                  {opened.includes(p.id) ? <><Check className="h-4 w-4" aria-hidden /> Abierto</> : "Escribir"}
                </a>
              </li>
            ))}
          </ul>
          {!list.length ? <p className="py-3 text-center text-[13px] text-slate-600">Nadie con ese nombre.</p> : null}
          {list.length > shown ? <button type="button" onClick={() => setShown(shown + PAGE)} className={btnClass("quiet", "sm", "mt-2")}>Ver más ({list.length - shown})</button> : null}
        </>
      )}
    </div>
  );
}
