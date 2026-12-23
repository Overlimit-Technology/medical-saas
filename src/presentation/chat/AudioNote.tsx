"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, Pause, Play, SendHorizontal, Square, Trash2 } from "lucide-react";
import { AUDIO_MAX_SECONDS, AUDIO_SPEEDS, audioFileName, audioSeconds, clock, mp3Url, speedLabel } from "@/lib/chat/audio";

const round = "grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-50";

/** Reproductor: escuchar, avanzar y cambiar la velocidad (1x, 1,5x, 2x). */
export function AudioMessage({ url, name, own = false }: { url: string; name?: string; own?: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [failed, setFailed] = useState(false);
  const [measured, setMeasured] = useState<number | null>(null);
  const total = audioSeconds(name) ?? measured ?? 0;

  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (playing) return el.pause();
    el.playbackRate = speed;
    el.play().then(() => setFailed(false)).catch(() => setFailed(true));
  };
  const nextSpeed = () => {
    const next = AUDIO_SPEEDS[(AUDIO_SPEEDS.indexOf(speed as (typeof AUDIO_SPEEDS)[number]) + 1) % AUDIO_SPEEDS.length];
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  };
  const chip = own ? "bg-white/25 hover:bg-white/40" : "bg-surface-2 hover:bg-line";

  return (
    <div className="flex w-64 max-w-full items-center gap-2.5">
      <audio
        ref={audio}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setAt(0); }}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setMeasured(e.currentTarget.duration)}
      >
        <source src={mp3Url(url)} />
        {mp3Url(url) !== url ? <source src={url} /> : null}
      </audio>
      <button type="button" onClick={toggle} aria-label={playing ? "Pausar audio" : "Escuchar audio"} className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${chip}`}>
        {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
      </button>
      <div className="min-w-0 flex-1">
        <input
          type="range"
          min={0}
          max={Math.max(total, 1)}
          step={0.1}
          value={Math.min(at, total)}
          onChange={(e) => { const t = Number(e.target.value); setAt(t); if (audio.current) audio.current.currentTime = t; }}
          aria-label="Avanzar en el audio"
          className="block w-full accent-current"
        />
        <span className="text-xs tabular-nums">{failed ? "No se pudo reproducir" : `${clock(at)} / ${clock(total)}`}</span>
      </div>
      <button type="button" onClick={nextSpeed} aria-label={`Velocidad ${speedLabel(speed)}. Cambiar`} className={`h-9 w-11 shrink-0 rounded-full text-xs font-semibold tabular-nums ${chip}`}>
        {speedLabel(speed)}
      </button>
    </div>
  );
}

/** Micrófono: graba hasta 3 minutos, deja escuchar y recién ahí se envía. */
export function AudioRecorder({ disabled, onSend }: { disabled: boolean; onSend: (file: File) => Promise<boolean | undefined> }) {
  const [phase, setPhase] = useState<"idle" | "recording" | "ready">("idle");
  const [seconds, setSeconds] = useState(0);
  const [take, setTake] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const alive = useRef(true);

  const stop = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      // Al cambiar de conversación se apaga el micrófono y no se envía nada.
      alive.current = false;
      stop();
    };
  }, [stop]);
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url); }, [take]);

  const start = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return setError("Este navegador no puede grabar audio.");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const denied = (e as DOMException)?.name === "NotAllowedError";
      return setError(denied ? "El navegador no tiene permiso para usar el micrófono. Actívalo en el candado, junto a la dirección." : "No encontramos un micrófono conectado.");
    }
    if (!alive.current) return stream.getTracks().forEach((t) => t.stop());
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 });
    const chunks: Blob[] = [];
    const began = Date.now();
    const timer = window.setInterval(() => {
      const s = (Date.now() - began) / 1000;
      setSeconds(Math.min(s, AUDIO_MAX_SECONDS));
      if (s >= AUDIO_MAX_SECONDS) stop();
    }, 200);
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      window.clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
      if (!alive.current) return;
      const length = Math.min((Date.now() - began) / 1000, AUDIO_MAX_SECONDS);
      const mime = (rec.mimeType || "audio/webm").split(";")[0];
      if (length < 1 || !chunks.length) {
        setPhase("idle");
        return setError("Quedó muy corto. Graba de nuevo.");
      }
      const file = new File(chunks, audioFileName(length, mime), { type: mime });
      setTake({ file, url: URL.createObjectURL(file) });
      setPhase("ready");
    };
    recorder.current = rec;
    setSeconds(0);
    rec.start(1000);
    setPhase("recording");
  };

  const discard = () => {
    setTake(null);
    setPhase("idle");
  };

  if (phase === "idle")
    return (
      <div className="relative">
        {error ? <p role="alert" className="absolute bottom-14 right-0 z-10 w-64 rounded-xl bg-[var(--warn-bg)] px-3 py-2 text-xs font-medium text-[var(--warn-text)]">{error}</p> : null}
        <button type="button" onClick={() => void start()} disabled={disabled} className={round} aria-label="Grabar un audio" title="Grabar un audio (máximo 3 minutos)">
          <Mic className="h-5 w-5" aria-hidden />
        </button>
      </div>
    );

  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex min-h-[56px] items-center gap-2 rounded-[20px] border border-line bg-surface px-3 py-1.5">
      {phase === "recording" ? (
        <>
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger" aria-hidden />
          <p className="flex-1 text-sm text-ink" role="status">Grabando <b className="tabular-nums">{clock(seconds)}</b> <span className="text-ink-2">de {clock(AUDIO_MAX_SECONDS)}</span></p>
          <button type="button" onClick={stop} className="inline-flex h-11 items-center gap-2 rounded-2xl bg-accent px-3.5 text-sm font-medium text-on-accent"><Square className="h-4 w-4" aria-hidden /> Terminar</button>
        </>
      ) : take ? (
        <>
          <button type="button" onClick={discard} disabled={disabled} className={round} aria-label="Borrar el audio"><Trash2 className="h-4 w-4" aria-hidden /></button>
          <div className="min-w-0 flex-1"><AudioMessage url={take.url} name={take.file.name} /></div>
          <button type="button" disabled={disabled} onClick={async () => { if (await onSend(take.file)) discard(); }} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-2xl bg-accent px-3.5 text-sm font-medium text-on-accent disabled:opacity-60">
            <SendHorizontal className="h-4 w-4" aria-hidden /> {disabled ? "Enviando..." : "Enviar"}
          </button>
        </>
      ) : null}
    </div>
  );
}
