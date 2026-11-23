"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, FileSignature, Lock, Play, Sparkles } from "lucide-react";
import { Button, Field, Input } from "@/presentation/ui";
import type { AttentionKind, AttentionTypeDef } from "@/lib/clinical/attentionTypes";

type PickerType = AttentionTypeDef & { hidden: boolean };

type Bootstrap = {
  visit: { id: string } | null;
  patient: { fullName: string };
  attention: { types: PickerType[]; suggestedKey: string | null; preselectedKey: string | null };
  consent: { signerName: string } | null;
};

type LoadState =
  | { status: "loading" }
  | { status: "locked" }
  | { status: "error"; message: string }
  | { status: "ready"; data: Bootstrap };

/** Grupos de plantillas en el orden en que un profesional las piensa. */
const GROUPS: { title: string; hint: string; kinds: AttentionKind[] }[] = [
  { title: "Primera visita", hint: "Evaluación inicial e historia completa.", kinds: ["first"] },
  { title: "Seguimiento", hint: "Controles y sesiones con lo de la última vez.", kinds: ["followup", "procedure", "closure"] },
  { title: "Libre", hint: "Sin plantilla: motivo y nota con tus palabras.", kinds: ["other"] },
];

const CONSENT_TEXT =
  "El paciente fue informado sobre la atención, sus objetivos, alternativas y riesgos, y acepta recibirla (Ley 20.584).";

/**
 * Iniciar la cita desde el mismo calendario: el profesional elige la plantilla (primera visita,
 * seguimiento de su especialidad o libre), firma el consentimiento si falta, y entra directo a la
 * consulta ya abierta.
 */
export default function QuickStart({ appointmentId, onBack }: { appointmentId: string; onBack: () => void }) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [selected, setSelected] = useState<string | null>(null);
  const [consentOk, setConsentOk] = useState(false);
  const [signer, setSigner] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [pinState, setPinState] = useState<{ hasPin: boolean; checking: boolean; error: string | null }>({ hasPin: true, checking: false, error: null });
  const [reloadKey, setReloadKey] = useState(0);
  const goToConsole = () => window.location.assign(`/atenciones/${appointmentId}`);

  useEffect(() => {
    let alive = true;
    setState({ status: "loading" });
    fetch(`/api/consultations/${appointmentId}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!alive) return;
        if (res.status === 423) {
          setState({ status: "locked" });
          const st = await fetch("/api/clinical/pin", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
          if (alive) setPinState((p) => ({ ...p, hasPin: Boolean(st?.item?.hasPin) && !st?.item?.blocked }));
          return;
        }
        if (!res.ok || !json?.ok) return setState({ status: "error", message: json?.error ?? "No pudimos abrir la cita." });
        const data = json.item as Bootstrap;
        if (data.visit) return goToConsole(); // ya estaba iniciada: se retoma
        setState({ status: "ready", data });
        setSelected(data.attention.preselectedKey ?? data.attention.suggestedKey ?? null);
        setSigner(data.patient.fullName);
      })
      .catch(() => alive && setState({ status: "error", message: "No pudimos abrir la cita. Revisa la conexión." }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appointmentId, reloadKey]);

  const unlock = async () => {
    if (pin.trim().length < 4) return setPinState((p) => ({ ...p, error: "El PIN tiene al menos 4 números." }));
    setPinState((p) => ({ ...p, checking: true, error: null }));
    const res = await fetch("/api/clinical/pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "unlock", pin: pin.trim() }),
    }).catch(() => null);
    const json = res ? await res.json().catch(() => null) : null;
    if (!res || !res.ok || !json?.ok) {
      setPinState((p) => ({ ...p, checking: false, error: json?.error ?? "PIN incorrecto." }));
      setPin("");
      return;
    }
    setPin("");
    setPinState((p) => ({ ...p, checking: false }));
    setReloadKey((k) => k + 1);
  };

  const groups = useMemo(() => {
    if (state.status !== "ready") return [];
    const visible = state.data.attention.types.filter((t) => !t.hidden);
    return GROUPS.map((g) => ({ ...g, types: visible.filter((t) => g.kinds.includes(t.kind)) })).filter((g) => g.types.length);
  }, [state]);

  const start = async () => {
    if (state.status !== "ready" || !selected) return;
    const needsConsent = !state.data.consent;
    if (needsConsent && (!consentOk || signer.trim().length < 2)) {
      setError("Marca el consentimiento y escribe quién lo firma.");
      return;
    }
    setStarting(true);
    setError(null);
    try {
      const res = await fetch(`/api/consultations/${appointmentId}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attentionTypeKey: selected, consent: needsConsent ? { signerName: signer.trim() } : null }),
      });
      const json = await res.json().catch(() => null);
      if (res.status === 423) return setState({ status: "locked" });
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo iniciar la cita.");
      goToConsole();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo iniciar la cita.");
      setStarting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 self-start text-sm font-medium text-ink-2 hover:text-ink">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Volver a la cita
      </button>

      {state.status === "loading" ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-2xl bg-surface-2" />
          ))}
        </div>
      ) : null}

      {state.status === "locked" ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface-2 p-4">
          <p className="flex items-center gap-2 font-semibold text-ink"><Lock className="h-4 w-4" aria-hidden /> Ingresa tu PIN clínico</p>
          {pinState.hasPin ? (
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void unlock();
              }}
            >
              <p className="text-sm text-ink-2">Por seguridad, la ficha clínica se abre con tu PIN.</p>
              <Input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                aria-label="PIN clínico"
                maxLength={12}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                placeholder="••••"
                autoFocus
              />
              {pinState.error ? <p role="alert" className="text-sm text-danger">{pinState.error}</p> : null}
              <Button type="submit" icon={Lock} loading={pinState.checking}>Desbloquear</Button>
            </form>
          ) : (
            <>
              <p className="text-sm text-ink-2">Aún no tienes PIN clínico (o quedó bloqueado). Créalo una vez en la consulta y después podrás iniciar citas desde aquí.</p>
              <Button icon={Play} onClick={goToConsole}>Ir a crear mi PIN</Button>
            </>
          )}
        </div>
      ) : null}

      {state.status === "error" ? <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{state.message}</p> : null}

      {state.status === "ready" ? (
        <>
          <div>
            <p className="font-display text-base font-bold text-ink">¿Qué atención es?</p>
            <p className="text-sm text-ink-2">Elige la plantilla y la consulta se abre lista para escribir.</p>
          </div>

          {groups.map((g) => (
            <section key={g.title} aria-label={g.title} className="flex flex-col gap-2">
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-ink-3">{g.title}</p>
                <p className="text-xs text-ink-3">{g.hint}</p>
              </div>
              <div className="flex flex-col gap-1.5" role="radiogroup" aria-label={g.title}>
                {g.types.map((t) => {
                  const active = selected === t.key;
                  const suggested = state.data.attention.suggestedKey === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setSelected(t.key)}
                      className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition ${
                        active ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line bg-surface hover:border-accent/60"
                      }`}
                    >
                      <span className="h-8 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: t.color }} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                          {t.name}
                          {suggested ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-semibold text-accent-strong">
                              <Sparkles className="h-3 w-3" aria-hidden /> Sugerida
                            </span>
                          ) : null}
                        </span>
                        <span className="block truncate text-xs text-ink-2">{t.description} · {t.durationMinutes} min</span>
                      </span>
                      {active ? <Check className="h-5 w-5 shrink-0 text-accent-strong" aria-hidden /> : null}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          {!state.data.consent ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface-2 p-3">
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" className="mt-0.5 h-5 w-5 accent-[rgb(var(--rd-accent-strong))]" checked={consentOk} onChange={(e) => setConsentOk(e.target.checked)} />
                <span className="text-sm text-ink-2">
                  <span className="flex items-center gap-1.5 font-semibold text-ink"><FileSignature className="h-4 w-4" aria-hidden /> Consentimiento informado</span>
                  {CONSENT_TEXT}
                </span>
              </label>
              <Field label="Firma">
                <Input value={signer} onChange={(e) => setSigner(e.target.value)} />
              </Field>
            </div>
          ) : null}

          {error ? <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p> : null}

          <Button icon={Play} fullWidth loading={starting} disabled={!selected} onClick={() => void start()}>
            Iniciar cita
          </Button>
        </>
      ) : null}
    </div>
  );
}
