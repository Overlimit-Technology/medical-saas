"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Eraser, ShieldCheck } from "lucide-react";
import type { Block } from "@/lib/documents/documentTemplate";

export type ConsentPublicInfo = {
  clinicName: string;
  clinicLogo: string | null;
  title: string;
  verifyWith: "birthDate" | "run";
  expiresAt: string;
  relations: readonly { value: string; label: string }[];
};

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo continuar. Inténtalo de nuevo.");
  return json;
}

/** Texto del consentimiento (copia fija) dibujado como texto: nunca como HTML. */
function ConsentText({ blocks }: { blocks: Block[] }) {
  return (
    <div className="flex flex-col gap-2 text-[15px] leading-relaxed text-ink">
      {blocks.map((b, i) => {
        if (b.kind === "pagebreak") return <hr key={i} className="my-2 border-line" />;
        if (b.kind === "table")
          return (
            <div key={i} className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <tbody>
                  {b.rows.map((row, r) => (
                    <tr key={r} className={row.header ? "bg-surface-2 font-semibold" : ""}>
                      {row.cells.map((c, k) => {
                        const Cell = row.header ? "th" : "td";
                        return (
                          <Cell key={k} className="border border-line px-2 py-1.5 text-left align-top">
                            {c.map((run, j) => (
                              <span key={j} className={`${run.bold ? "font-semibold" : ""} ${run.italic ? "italic" : ""} whitespace-pre-wrap`}>
                                {run.text}
                              </span>
                            ))}
                          </Cell>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        const runs = b.runs.map((r, j) => (
          <span key={j} className={`${r.bold ? "font-semibold" : ""} ${r.italic ? "italic" : ""} whitespace-pre-wrap`}>
            {r.text}
          </span>
        ));
        const align = b.align === "center" ? "text-center" : b.align === "right" ? "text-right" : "";
        if (b.kind === "h2") return <h3 key={i} className={`mt-2 text-lg font-semibold ${align}`}>{runs}</h3>;
        if (b.kind === "h3") return <h4 key={i} className={`mt-1 font-semibold ${align}`}>{runs}</h4>;
        if (b.kind === "li")
          return (
            <p key={i} className="flex gap-2" style={{ paddingLeft: `${b.depth * 16}px` }}>
              <span className="shrink-0 text-ink-3">{b.marker}</span>
              <span>{runs}</span>
            </p>
          );
        return <p key={i} className={align}>{runs}</p>;
      })}
    </div>
  );
}

/** Recuadro para firmar con el dedo, lápiz o mouse. Devuelve la firma como PNG (data URL). */
function SignaturePad({ onChange }: { onChange: (dataUrl: string | null) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const strokes = useRef(0);

  const setup = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111827";
    strokes.current = 0;
    onChange(null);
  }, [onChange]);

  useEffect(() => {
    setup();
  }, [setup]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  return (
    <div>
      <div className="relative rounded-2xl border-2 border-dashed border-line bg-white">
        <canvas
          ref={canvasRef}
          aria-label="Recuadro para firmar"
          className="block h-44 w-full touch-none rounded-2xl"
          onPointerDown={(e) => {
            const ctx = e.currentTarget.getContext("2d");
            if (!ctx) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            const p = point(e);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return;
            const ctx = e.currentTarget.getContext("2d");
            if (!ctx) return;
            const p = point(e);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
          }}
          onPointerUp={(e) => {
            if (!drawing.current) return;
            drawing.current = false;
            strokes.current += 1;
            onChange(e.currentTarget.toDataURL("image/png"));
          }}
        />
        <span className="pointer-events-none absolute bottom-3 left-4 right-4 border-t border-line" aria-hidden />
      </div>
      <button type="button" onClick={setup} className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-ink-2 hover:text-ink">
        <Eraser className="h-4 w-4" aria-hidden /> Borrar y firmar de nuevo
      </button>
    </div>
  );
}

/**
 * PA04 · Pasos para firmar un consentimiento: verificar la identidad, leer el texto, indicar quién firma, firmar y
 * aceptar. Lo usan la página del enlace (celular) y la tableta en recepción.
 */
/**
 * Flujo de firma. Con `token` (enlace o tableta) primero verifica la identidad; con `portalUrl` (F-019, portal del
 * paciente con sesión iniciada) carga el texto directamente y firma en esa misma dirección.
 */
export default function ConsentSigningFlow({ token, portalUrl, info, onDone }: { token?: string; portalUrl?: string; info: ConsentPublicInfo; onDone?: () => void }) {
  const [step, setStep] = useState<"verify" | "loading" | "sign" | "done">(portalUrl ? "loading" : "verify");
  const [answer, setAnswer] = useState("");
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [firstName, setFirstName] = useState("");
  const [signerName, setSignerName] = useState("");
  const [relation, setRelation] = useState("SELF");
  const [signature, setSignature] = useState<string | null>(null);
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/public/consents/${encodeURIComponent(token ?? "")}`;

  useEffect(() => {
    if (!portalUrl) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(portalUrl, { cache: "no-store" });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No pudimos abrir el consentimiento.");
        if (cancelled) return;
        setBlocks(json.blocks);
        setFirstName(json.patientFirstName);
        setStep("sign");
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "No pudimos abrir el consentimiento.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [portalUrl]);

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const json = await post(`${base}/verify`, { answer });
      setBlocks(json.blocks);
      setFirstName(json.patientFirstName);
      setStep("sign");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo verificar.");
    } finally {
      setBusy(false);
    }
  };

  const sign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signature) return setError("Dibuja tu firma en el recuadro.");
    if (!accept) return setError("Marca que leíste y aceptas el consentimiento.");
    setBusy(true);
    setError(null);
    try {
      if (portalUrl) await post(portalUrl, { signerName, relation, signature, accept: true });
      else await post(`${base}/sign`, { answer, signerName, relation, signature, accept: true });
      setStep("done");
      onDone?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la firma.");
    } finally {
      setBusy(false);
    }
  };

  const inputClass = "w-full rounded-xl border border-line bg-surface px-3.5 py-3 text-[16px] text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/20";

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        {info.clinicLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={info.clinicLogo} alt="" className="h-10 w-auto max-w-[120px] object-contain" />
        ) : null}
        <div>
          <p className="text-sm text-ink-3">{info.clinicName}</p>
          <h1 className="text-xl font-semibold text-ink">{info.title}</h1>
        </div>
      </header>

      {error ? (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {step === "loading" ? (
        error ? null : <p className="text-[15px] text-ink-2">Cargando el consentimiento…</p>
      ) : step === "verify" ? (
        <form onSubmit={verify} className="flex flex-col gap-4">
          <p className="flex items-start gap-2 text-[15px] text-ink-2">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent-strong" aria-hidden />
            Para proteger tus datos, primero confirma que eres tú (o que firmas por el paciente).
          </p>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-2">
            {info.verifyWith === "birthDate" ? "Fecha de nacimiento del paciente" : "RUT del paciente"}
            {info.verifyWith === "birthDate" ? (
              <input type="date" required value={answer} onChange={(e) => setAnswer(e.target.value)} className={inputClass} />
            ) : (
              <input type="text" required inputMode="text" autoComplete="off" placeholder="12.345.678-5" value={answer} onChange={(e) => setAnswer(e.target.value)} className={inputClass} />
            )}
          </label>
          <button type="submit" disabled={busy || !answer} className="rounded-full bg-accent px-5 py-3 text-[15px] font-semibold text-on-accent transition hover:bg-accent-strong disabled:opacity-50">
            {busy ? "Revisando…" : "Continuar"}
          </button>
        </form>
      ) : step === "sign" ? (
        <form onSubmit={sign} className="flex flex-col gap-5">
          <p className="text-[15px] text-ink-2">Hola {firstName}. Lee el consentimiento completo antes de firmar.</p>
          <div className="max-h-[45vh] overflow-y-auto rounded-2xl border border-line bg-surface-2 p-4">
            <ConsentText blocks={blocks} />
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-2">
            ¿Quién firma?
            <select value={relation} onChange={(e) => setRelation(e.target.value)} className={inputClass}>
              {info.relations.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-2">
            Tu nombre completo
            <input type="text" required minLength={3} maxLength={120} autoComplete="name" value={signerName} onChange={(e) => setSignerName(e.target.value)} className={inputClass} />
          </label>
          <div>
            <p className="mb-1.5 text-sm font-medium text-ink-2">Tu firma</p>
            <SignaturePad onChange={setSignature} />
          </div>
          <label className="flex items-start gap-3 text-[15px] text-ink">
            <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]" />
            Leí el consentimiento, entendí lo que explica y lo acepto.
          </label>
          <button type="submit" disabled={busy} className="rounded-full bg-accent px-5 py-3 text-[15px] font-semibold text-on-accent transition hover:bg-accent-strong disabled:opacity-50">
            {busy ? "Guardando…" : "Firmar"}
          </button>
          <p className="text-xs text-ink-3">Se guarda una copia de este texto con tu firma, la fecha y hora y desde dónde firmaste.</p>
        </form>
      ) : (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <CheckCircle2 className="h-12 w-12 text-success" aria-hidden />
          <p className="text-lg font-semibold text-ink">Consentimiento firmado</p>
          <p className="text-[15px] text-ink-2">Gracias. {info.clinicName} ya lo tiene registrado.</p>
        </div>
      )}
    </div>
  );
}
