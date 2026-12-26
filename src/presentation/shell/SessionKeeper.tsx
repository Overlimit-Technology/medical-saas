"use client";

/**
 * Cuida la sesión mientras alguien trabaja.
 *
 * - Si se está usando la app (toques o teclado), la alarga sola. Lo que la app pide por su cuenta no cuenta como uso.
 * - Si igual se cierra, no manda a nadie al inicio: tapa la pantalla, deja todo montado debajo y pide la contraseña ahí
 *   mismo. Nada de lo escrito se guarda en el navegador.
 * - Si en otra pestaña entró otra persona, esta también se tapa: así nada queda guardado con el nombre equivocado.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, LockKeyhole, UsersRound } from "lucide-react";
import { usePortalTarget } from "@/presentation/common/dialogs/usePortalTarget";
import { Button, Field, Input } from "@/presentation/ui";
import { toast } from "@/presentation/ui/toast";
import { SESSION_BACK_EVENT, refreshShell, type Shell } from "@/presentation/shell/useShell";
import type { SessionState } from "@/server/auth/renewSession";

const LOOK_EVERY_MS = 30_000;
const RENEW_EVERY_MS = 10 * 60_000;

type Closed = { why: "expired" | "other"; pending: SessionState["pending"] };

/** undefined: no se pudo saber (sin internet). null: ya no sirve. */
async function ask(method: "GET" | "POST"): Promise<SessionState | null | undefined> {
  const res = await fetch("/api/auth/session", { method, cache: "no-store" }).catch(() => null);
  if (res?.status === 401) return null;
  const json = await res?.json().catch(() => null);
  return res?.ok && json?.ok ? (json.item as SessionState) : undefined;
}

/** Una dirección de la app que pide sesión. Las de ingreso responden 401 cuando la clave está mal: esas no cuentan. */
function needsSession(input: RequestInfo | URL) {
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
  return url.origin === window.location.origin && url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/auth/");
}

export default function SessionKeeper({ shell }: { shell: Shell }) {
  const [closed, setClosed] = useState<Closed | null>(null);
  const covered = useRef(false);
  const mine = useRef<{ userId: string; clinicId: string | null } | null>(null);
  const clinicId = useRef<string | null>(null);
  clinicId.current = mine.current?.clinicId ?? shell.activeClinic?.id ?? null;
  const endsAt = useRef(Infinity);
  const used = useRef(0);
  const renewed = useRef(0);
  const looking = useRef<Promise<string | null> | null>(null);

  const cover = useCallback((next: Closed | null) => {
    covered.current = next !== null;
    setClosed(next);
  }, []);

  /** Devuelve por qué no se puede seguir, o null. */
  const check = useCallback(
    async (method: "GET" | "POST") => {
      const s = await ask(method);
      if (s === undefined) return "No pudimos comprobar tu sesión. Revisa tu internet y prueba de nuevo.";
      if (s === null) {
        cover({ why: "expired", pending: null });
        return "No pudimos abrir tu sesión. Prueba de nuevo.";
      }
      mine.current ??= { userId: s.userId, clinicId: s.clinicId };
      if (s.userId !== mine.current.userId) {
        cover({ why: "other", pending: null });
        return null;
      }
      endsAt.current = s.exp * 1000;
      if (!covered.current) return null;
      if (s.pending) {
        cover({ why: "expired", pending: s.pending });
        return null;
      }
      const wanted = clinicId.current;
      if (wanted && s.clinicId !== wanted) {
        const res = await fetch("/api/clinics/select", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clinicId: wanted }) }).catch(() => null);
        if (!res?.ok) return "Entraste, pero no pudimos volver a esta sede. Prueba de nuevo.";
      }
      cover(null);
      window.dispatchEvent(new Event(SESSION_BACK_EVENT));
      refreshShell();
      toast("Listo, sigue donde quedaste");
      return null;
    },
    [cover],
  );

  const look = useCallback(
    (method: "GET" | "POST") => {
      looking.current ??= check(method).finally(() => {
        looking.current = null;
      });
      return looking.current;
    },
    [check],
  );

  /** Recién entró: lo que se haya preguntado antes ya no vale. */
  const again = useCallback(async () => {
    await looking.current;
    return look("GET");
  }, [look]);

  useEffect(() => {
    // Abrir la app también es usarla.
    renewed.current = Date.now();
    void look("POST");

    const onUse = () => {
      used.current = Date.now();
    };
    const onReturn = () => {
      if (document.visibilityState === "visible") void look("GET");
    };
    const timer = window.setInterval(() => {
      if (covered.current) return;
      const now = Date.now();
      if (now >= endsAt.current) void look("GET");
      else if (used.current > renewed.current && now - renewed.current >= RENEW_EVERY_MS) {
        renewed.current = now;
        void look("POST");
      }
    }, LOOK_EVERY_MS);

    window.addEventListener("pointerdown", onUse, true);
    window.addEventListener("keydown", onUse, true);
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", onUse, true);
      window.removeEventListener("keydown", onUse, true);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [look]);

  // Si algo de la app responde «sin sesión», se comprueba al tiro en vez de esperar al reloj.
  useEffect(() => {
    const real = window.fetch;
    const watched: typeof window.fetch = async (input, init) => {
      const res = await real(input, init);
      if (res.status === 401 && !covered.current && needsSession(input)) void look("GET");
      return res;
    };
    window.fetch = watched;
    return () => {
      if (window.fetch === watched) window.fetch = real;
    };
  }, [look]);

  if (!closed) return null;
  const { profile } = shell;
  const person = profile && { userId: mine.current?.userId ?? null, email: profile.email, name: `${profile.firstName} ${profile.lastName}`.trim() || profile.email };
  return <ComeBack closed={closed} person={person} onIn={again} />;
}

type Person = { userId: string | null; email: string; name: string };
type Step = "password" | "code" | "both";
type Attempt = { done?: boolean; error?: string; step?: Step };

async function send(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const json = (await res?.json().catch(() => null)) ?? {};
  const error: string = json.message ?? json.error ?? "No pudimos entrar. Revisa tu internet y prueba de nuevo.";
  return { ok: res?.ok === true && json.ok !== false, json, error };
}

async function signIn(person: Person, step: Step, password: string, code: string): Promise<Attempt> {
  if (step === "code") {
    const r = await send("/api/auth/login/verify", { code, remember: false });
    // Ese paso dura 5 minutos: si se pasó, se parte otra vez por la contraseña.
    return r.ok ? { done: true } : { error: r.error, step: ["EXPIRED", "LOCKED"].includes(r.json.code) ? "password" : undefined };
  }
  // En un computador compartido se vuelve por su propia puerta: así conserva los perfiles y su plazo.
  const device = await fetch("/api/auth/device", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
  if (device?.active && (device.profiles as Array<{ userId: string }> | undefined)?.some((p) => p.userId === person.userId)) {
    const r = await send("/api/auth/switch", { userId: person.userId, password, ...(code ? { code } : {}) });
    return r.ok ? { done: true } : { error: r.error, step: r.json.requiresCode ? "both" : undefined };
  }
  const r = await send("/api/auth/login", { email: person.email, password });
  if (!r.ok) return { error: r.error };
  return r.json.mfaRequired ? { step: "code" } : { done: true };
}

function ComeBack({ closed, person, onIn }: { closed: Closed; person: Person | null; onIn: () => Promise<string | null> }) {
  const target = usePortalTarget();
  const panel = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<Step>("password");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const other = closed.why === "other";

  useEffect(() => {
    if (!target) return;
    const before = document.activeElement as HTMLElement | null;
    const items = () => Array.from(panel.current?.querySelectorAll<HTMLElement>("input:not([readonly]),button:not([disabled]),a[href]") ?? []);
    items()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      // Nada de lo que quedó debajo escucha el teclado: Escape, por ejemplo, cerraría un panel con lo escrito.
      e.stopPropagation();
      if (e.key !== "Tab") return;
      e.preventDefault();
      const all = items();
      const at = all.indexOf(document.activeElement as HTMLElement);
      all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (before && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, [target]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!person || busy) return;
    setBusy(true);
    setError(null);
    const r = await signIn(person, step, password, code.trim());
    if (r.step) {
      setStep(r.step);
      setCode("");
    }
    setError(r.done ? await onIn() : r.error ?? null);
    setBusy(false);
  };

  if (!target) return null;
  const Icon = other ? UsersRound : LockKeyhole;
  return createPortal(
    <div className="fixed inset-0 z-[10060] flex items-center justify-center overflow-y-auto bg-surface-2 px-4 py-8 text-ink">
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="zs-session-title" className="w-full max-w-sm rounded-3xl border border-line bg-surface p-7 shadow-2xl shadow-slate-900/10">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-strong">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <h2 id="zs-session-title" className="mt-4 font-display text-xl font-bold">
          {closed.pending ? "Falta un paso para seguir" : other ? "Entró otra persona en este navegador" : "Tu sesión se cerró"}
        </h2>
        {closed.pending ? (
          <>
            <p className="mt-1.5 text-sm text-ink-2">
              {closed.pending === "password" ? "Tienes que crear una contraseña nueva." : "Tu clínica pide activar el código de seguridad."} Se abre en otra pestaña. Al terminar, vuelve aquí: lo que estabas haciendo te espera.
            </p>
            <a
              href={closed.pending === "password" ? "/cambiar-clave" : "/configurar-2fa"}
              target="_blank"
              rel="noreferrer"
              className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-full border border-accent bg-accent px-5 text-sm font-semibold text-on-accent"
            >
              {closed.pending === "password" ? "Crear contraseña" : "Activar el código"} <ExternalLink className="h-4 w-4" aria-hidden />
            </a>
          </>
        ) : person ? (
          <>
            <p className="mt-1.5 text-sm text-ink-2">
              {other ? `Para seguir en esta pantalla como ${person.name}, escribe tu contraseña.` : `${person.name}, escribe tu contraseña para seguir.`} Lo que estabas haciendo sigue aquí, tal como lo dejaste.
            </p>
            <form onSubmit={submit} className="mt-5 flex flex-col gap-4">
              {/* Para que el navegador ofrezca la contraseña guardada de esta persona. */}
              <input type="email" name="username" autoComplete="username" value={person.email} readOnly tabIndex={-1} aria-hidden className="sr-only" />
              {step === "code" ? null : (
                <Field label="Contraseña">
                  <Input type="password" name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
              )}
              {step === "password" ? null : (
                <Field label="Código de seguridad" hint="El de 6 números de tu aplicación, o uno de recuperación.">
                  <Input autoFocus name="code" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
                </Field>
              )}
              {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
              <Button type="submit" fullWidth loading={busy} disabled={step === "code" ? !code.trim() : !password}>
                Seguir donde estaba
              </Button>
            </form>
          </>
        ) : (
          <p className="mt-1.5 text-sm text-ink-2">Vuelve a entrar para seguir.</p>
        )}
        <div className="mt-5 border-t border-line pt-4 text-center">
          {other ? (
            // eslint-disable-next-line @next/next/no-html-link-for-pages -- recarga completa a propósito: en este equipo quedó abierta otra cuenta
            <a href="/" className="text-sm font-medium text-accent-strong hover:underline">Ir a la cuenta que está abierta</a>
          ) : (
            <form action="/api/auth/logout" method="post">
              <button type="submit" className="text-sm font-medium text-accent-strong hover:underline">{person ? "Entrar con otra cuenta" : "Ir a la pantalla de ingreso"}</button>
            </form>
          )}
          {person ? <p className="mt-1 text-xs text-ink-3">Se pierde lo que no alcanzaste a guardar aquí.</p> : null}
        </div>
      </div>
    </div>,
    target,
  );
}
