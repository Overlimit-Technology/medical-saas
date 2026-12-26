"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Lock, LogOut, ShieldAlert, UserPlus, UsersRound, X } from "lucide-react";
import { SHARED_RISK_POINTS, SHARED_RISK_TITLE } from "./sharedSessionCopy";
import { useConfirm } from "./dialogs";
import { useFocusTrap } from "./dialogs/useFocusTrap";
import { usePortalTarget, usePresence } from "./dialogs/usePortalTarget";

type DeviceProfile = {
  userId: string;
  name: string;
  role: string;
  active: boolean;
  requiresPassword: boolean;
};

type DeviceInfo = {
  available: boolean;
  active: boolean;
  idleMinutes: number;
  profiles: DeviceProfile[];
};

type ModalState =
  | { kind: "activate" }
  | { kind: "add" }
  | { kind: "password"; profile: DeviceProfile }
  | null;

const ROLE_LABEL: Record<string, string> = { ADMIN: "Administrador", DOCTOR: "Profesional", SECRETARY: "Secretaria" };
const ACTIVITY_KEY = "mg_last_activity";

async function post(url: string, body?: unknown) {
  const res = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; requiresCode?: boolean };
  if (!res.ok || json.ok === false) {
    // PS06: requiresCode = la persona tiene 2FA; el formulario muestra el campo del código.
    throw Object.assign(new Error(json.error ?? "No se pudo completar la acción."), { requiresCode: json.requiresCode === true });
  }
  return json;
}

/** Recarga completa: reinicia el estado del cliente para no filtrar datos entre perfiles. */
function reloadApp() {
  window.location.assign("/");
}

function useIdleLock(enabled: boolean, idleMinutes: number) {
  useEffect(() => {
    if (!enabled) return;
    const touch = () => {
      try {
        window.localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
      } catch {
        // sin almacenamiento: se usa solo el valor en memoria
      }
      memory.current = Date.now();
    };
    const memory = { current: Date.now() };
    touch();
    let lastWrite = Date.now();
    const onActivity = () => {
      if (Date.now() - lastWrite > 5000) {
        lastWrite = Date.now();
        touch();
      }
    };
    const events = ["mousemove", "mousedown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((name) => window.addEventListener(name, onActivity, { passive: true }));

    const timer = window.setInterval(() => {
      let last = memory.current;
      try {
        last = Math.max(last, Number(window.localStorage.getItem(ACTIVITY_KEY)) || 0);
      } catch {
        // ignorar
      }
      if (Date.now() - last >= idleMinutes * 60_000) {
        window.clearInterval(timer);
        void post("/api/auth/device/lock?reason=idle")
          .catch(() => undefined)
          .finally(reloadApp);
      }
    }, 10_000);

    return () => {
      events.forEach((name) => window.removeEventListener(name, onActivity));
      window.clearInterval(timer);
    };
  }, [enabled, idleMinutes]);
}

export default function SharedSessionSwitcher({ collapsed }: { collapsed: boolean }) {
  const [info, setInfo] = useState<DeviceInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [modal, setModal] = useState<ModalState>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  useEffect(() => setNeedsCode(false), [modal]);
  const btnRef = useRef<HTMLButtonElement>(null);
  const confirmDialog = useConfirm();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/device", { credentials: "include", cache: "no-store" });
      const json = await res.json();
      if (json?.ok) setInfo(json as DeviceInfo);
    } catch {
      setInfo(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useIdleLock(info?.active === true, info?.idleMinutes ?? 10);

  if (!info || (!info.available && !info.active)) return null;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      reloadApp();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo completar la acción.");
      if ((err as { requiresCode?: boolean }).requiresCode) setNeedsCode(true);
      setBusy(false);
    }
  };

  const switchTo = (profile: DeviceProfile) => {
    if (profile.active) return;
    if (profile.requiresPassword) {
      setError(null);
      setModal({ kind: "password", profile });
      return;
    }
    void run(() => post("/api/auth/switch", { userId: profile.userId })).then(() => undefined);
    // Si el servidor exige contrasena (ventana vencida), se pide en el modal.
  };

  const baseBtn =
    "flex min-h-[44px] w-full items-center gap-3 rounded-full px-3.5 py-2 text-left text-sm font-medium leading-4 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink";

  const current = info.profiles.find((p) => p.active);

  return (
    <div className="relative">
      {!info.active ? (
        <button type="button" onClick={() => { setError(null); setModal({ kind: "activate" }); }} className={`${baseBtn} ${collapsed ? "justify-center px-0" : ""}`} title="Compartir este equipo">
          <UsersRound className="h-[17px] w-[17px] shrink-0" strokeWidth={2} />
          {!collapsed && <span className="flex-1">Compartir este equipo</span>}
        </button>
      ) : (
        <>
          <button ref={btnRef} type="button" onClick={() => setOpen((v) => !v)} className={`${baseBtn} ${collapsed ? "justify-center px-0" : ""}`} title="Cambiar de usuario" aria-haspopup="menu" aria-expanded={open}>
            <UsersRound className="h-[17px] w-[17px] shrink-0" strokeWidth={2} />
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block">Cambiar de usuario</span>
                <span className="block truncate text-xs text-ink-3">{current?.name}</span>
              </span>
            )}
          </button>

          <ProfileMenu open={open} anchorRef={btnRef} collapsed={collapsed} onClose={() => setOpen(false)}>
              <p className="px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-ink-3">Perfiles en este equipo</p>
              <ul className="space-y-0.5">
                {info.profiles.map((profile) => (
                  <li key={profile.userId}>
                    <button
                      type="button"
                      role="menuitem"
                      aria-current={profile.active ? "true" : undefined}
                      disabled={busy}
                      onClick={() => switchTo(profile)}
                      className={`flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm ${profile.active ? "bg-accent text-accent-strong" : "hover:bg-surface-2"}`}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-on-accent">
                        {profile.name.charAt(0).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{profile.name}</span>
                        <span className="block text-[11px] text-ink-2">
                          {ROLE_LABEL[profile.role] ?? profile.role}
                          {profile.active ? " - activo" : profile.requiresPassword ? " - pide contraseña" : ""}
                        </span>
                      </span>
                      {!profile.active && profile.requiresPassword && <Lock className="h-3.5 w-3.5 text-ink-3" />}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="my-2 border-t border-line" />
              <MenuButton icon={UserPlus} onClick={() => { setOpen(false); setError(null); setModal({ kind: "add" }); }}>Agregar otro profesional</MenuButton>
              <MenuButton icon={Lock} onClick={() => void run(() => post("/api/auth/device/lock"))}>Bloquear pantalla</MenuButton>
              <form action="/api/auth/logout" method="post">
                <MenuButton icon={LogOut} submit>Cerrar mi sesión</MenuButton>
              </form>
              <form action="/api/auth/logout" method="post">
                <input type="hidden" name="scope" value="all" />
                <MenuButton icon={LogOut} submit>Cerrar todas las sesiones</MenuButton>
              </form>
              <MenuButton
                icon={ShieldAlert}
                onClick={async () => {
                  setOpen(false);
                  const ok = await confirmDialog({
                    title: "Desactivar modo compartido",
                    message: "Se cerrarán las sesiones de los demás perfiles de este equipo y se desactivará el modo compartido. Tu sesión sigue abierta.",
                    confirmLabel: "Desactivar",
                    tone: "danger",
                  });
                  if (ok) void run(() => fetch("/api/auth/device", { method: "DELETE", credentials: "include" }));
                }}
              >
                Desactivar modo compartido
              </MenuButton>
              {error && <p className="px-2 pt-1 text-xs text-danger">{error}</p>}
          </ProfileMenu>
        </>
      )}

      {modal?.kind === "activate" && (
        <Modal title={SHARED_RISK_TITLE} onClose={() => setModal(null)}>
          <ActivateForm
            busy={busy}
            error={error}
            onSubmit={(password) => run(() => post("/api/auth/device", { password, accept: true }))}
          />
        </Modal>
      )}
      {modal?.kind === "add" && (
        <Modal title="Agregar otro profesional" onClose={() => setModal(null)}>
          <CredentialsForm
            askEmail
            busy={busy}
            error={error}
            submitLabel="Agregar y cambiar"
            description="El profesional inicia sesión con su correo y contraseña. Tu sesión queda guardada en este equipo."
            askCode={needsCode}
            onSubmit={(email, password, code) => run(() => post("/api/auth/device/add", { email, password, ...(code ? { code } : {}) }))}
          />
        </Modal>
      )}
      {modal?.kind === "password" && (
        <Modal title={`Ingresar como ${modal.profile.name}`} onClose={() => setModal(null)}>
          <CredentialsForm
            busy={busy}
            error={error}
            submitLabel="Cambiar de usuario"
            description="Por seguridad debes ingresar tu contraseña para volver a tu sesión."
            askCode={needsCode}
            onSubmit={(_email, password, code) => run(() => post("/api/auth/switch", { userId: modal.profile.userId, password, ...(code ? { code } : {}) }))}
          />
        </Modal>
      )}
    </div>
  );
}

function MenuButton({
  icon: Icon,
  children,
  onClick,
  submit,
}: {
  icon: typeof Lock;
  children: React.ReactNode;
  onClick?: () => void;
  submit?: boolean;
}) {
  return (
    <button
      type={submit ? "submit" : "button"}
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm text-ink hover:bg-surface-2"
    >
      <Icon className="h-4 w-4 text-ink-3" />
      {children}
    </button>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const target = usePortalTarget();
  const [open, setOpen] = useState(true);
  const { mounted, visible } = usePresence(open, 180);
  const panelRef = useRef<HTMLDivElement>(null);
  const closed = useRef(false);

  const requestClose = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (!open && !mounted && !closed.current) {
      closed.current = true;
      onClose();
    }
  }, [open, mounted, onClose]);
  useFocusTrap(panelRef, mounted && open);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        requestClose();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [requestClose]);

  if (!target || !mounted) return null;
  return createPortal(
    <div
      className={`fixed inset-0 z-[10000] flex items-center justify-center bg-ink/50 p-4 transition-opacity duration-200 motion-reduce:transition-none ${visible ? "opacity-100" : "opacity-0"}`}
      style={{ fontFamily: "var(--zs-font-body), system-ui, sans-serif" }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-surface p-6 text-ink shadow-2xl outline-none transition duration-200 motion-reduce:transition-none ${visible ? "translate-y-0 scale-100 opacity-100" : "translate-y-3 scale-95 opacity-0"}`}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          <button type="button" onClick={requestClose} className="rounded-lg p-1 text-ink-3 hover:bg-surface-2" aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    target,
  );
}

/**
 * Menu desplegable en portal (document.body o el elemento a pantalla completa) con position fixed
 * calculada respecto al boton: queda sobre todo, se voltea arriba/abajo o se desplaza para no cortarse.
 */
function ProfileMenu({
  open,
  anchorRef,
  collapsed,
  onClose,
  children,
}: {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  collapsed: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const target = usePortalTarget();
  const { mounted, visible } = usePresence(open, 150);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxHeight: number; origin: string } | null>(null);

  const place = useCallback(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!anchor || !menu) return;
    const r = anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const M = 8;
    const GAP = 8;
    const width = Math.min(264, vw - 2 * M);
    const maxHeight = vh - 2 * M;
    const h = Math.min(menu.scrollHeight, maxHeight);
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

    if (collapsed && r.right + GAP + width <= vw - M) {
      // Sidebar colapsado: se abre al costado, alineado con la base del boton.
      setPos({ top: clamp(r.bottom - h, M, vh - h - M), left: r.right + GAP, width, maxHeight, origin: "left bottom" });
      return;
    }
    const left = clamp(r.left, M, vw - width - M);
    const above = r.top - GAP - M;
    const below = vh - r.bottom - GAP - M;
    const up = h <= above || above >= below;
    const top = up ? clamp(r.top - GAP - h, M, vh - h - M) : clamp(r.bottom + GAP, M, vh - h - M);
    setPos({ top, left, width, maxHeight, origin: `${clamp(r.left + r.width / 2 - left, 0, width)}px ${up ? "bottom" : "top"}` });
  }, [anchorRef, collapsed]);

  useLayoutEffect(() => {
    if (!mounted) {
      setPos(null);
      return;
    }
    place();
  }, [mounted, place, children]);

  useEffect(() => {
    if (!mounted) return;
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [mounted, place]);

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []);

  // Foco inicial al abrir: el perfil activo o el primer elemento.
  const placed = pos !== null;
  useEffect(() => {
    if (!open || !placed) return;
    const list = items();
    (list.find((el) => el.getAttribute("aria-current") === "true") ?? list[0])?.focus({ preventScroll: true });
  }, [open, placed]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent | TouchEvent) => {
      const node = event.target as Node;
      if (menuRef.current?.contains(node) || anchorRef.current?.contains(node)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        anchorRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, onClose, anchorRef]);

  const onMenuKey = (event: React.KeyboardEvent) => {
    const list = items();
    if (list.length === 0) return;
    const index = list.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === "ArrowDown") next = (index + 1) % list.length;
    else if (event.key === "ArrowUp") next = (index - 1 + list.length) % list.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = list.length - 1;
    else if (event.key === "Tab") {
      onClose();
      return;
    }
    if (next >= 0) {
      event.preventDefault();
      list[next].focus();
    }
  };

  if (!target || !mounted) return null;
  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Cambiar de usuario"
      onKeyDown={onMenuKey}
      style={{
        position: "fixed",
        top: pos?.top ?? 0,
        left: pos?.left ?? 0,
        width: pos?.width ?? 264,
        maxHeight: pos?.maxHeight,
        transformOrigin: pos?.origin,
        visibility: pos ? "visible" : "hidden",
        fontFamily: "var(--zs-font-body), system-ui, sans-serif",
      }}
      className={`z-[10000] overflow-y-auto rounded-2xl border border-line bg-surface p-2 text-ink shadow-xl transition duration-150 ease-out motion-reduce:transition-none ${visible && pos ? "scale-100 opacity-100" : "scale-95 opacity-0"}`}
    >
      {children}
    </div>,
    target,
  );
}

const inputClass = "h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm text-ink outline-none focus:border-accent";
const primaryClass = "h-10 w-full rounded-xl bg-accent text-sm font-semibold text-on-accent hover:bg-accent disabled:opacity-50";

function ActivateForm({ busy, error, onSubmit }: { busy: boolean; error: string | null; onSubmit: (password: string) => void }) {
  const [accepted, setAccepted] = useState(false);
  const [password, setPassword] = useState("");
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (accepted && password) onSubmit(password);
      }}
    >
      <div className="rounded-xl border border-warning/30 bg-warning-soft p-3 text-xs leading-5 text-warning">
        <p className="mb-1 flex items-center gap-1.5 font-semibold"><ShieldAlert className="h-4 w-4" />Aviso de riesgos</p>
        <ul className="list-disc space-y-1 pl-4">
          {SHARED_RISK_POINTS.map((point) => <li key={point}>{point}</li>)}
        </ul>
      </div>
      <label className="flex items-start gap-2 text-sm text-ink">
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 h-4 w-4 accent-accent-mid" />
        Entiendo los riesgos y los acepto.
      </label>
      <label className="block text-xs font-medium text-ink-2">
        Reingresa tu contraseña para confirmar
        <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputClass} mt-1`} />
      </label>
      {error && <p className="text-sm text-danger">{error}</p>}
      <button type="submit" disabled={busy || !accepted || !password} className={primaryClass}>
        {busy ? "Activando..." : "Activar en este equipo"}
      </button>
    </form>
  );
}

export function CredentialsForm({
  askEmail,
  askCode,
  busy,
  error,
  submitLabel,
  description,
  onSubmit,
}: {
  askEmail?: boolean;
  /** PS06: la persona tiene segundo factor; se pide el código junto con la contraseña. */
  askCode?: boolean;
  busy: boolean;
  error: string | null;
  submitLabel: string;
  description?: string;
  onSubmit: (email: string, password: string, code?: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(email, password, askCode ? code.trim() : undefined);
      }}
    >
      {description && <p className="text-sm text-ink-2">{description}</p>}
      {askEmail && (
        <label className="block text-xs font-medium text-ink-2">
          Correo electrónico
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
      )}
      <label className="block text-xs font-medium text-ink-2">
        Contraseña
        <input type="password" autoComplete="current-password" autoFocus={!askEmail} value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputClass} mt-1`} />
      </label>
      {askCode && (
        <label className="block text-xs font-medium text-ink-2">
          Código de tu app autenticadora (o un código de recuperación)
          <input inputMode="text" autoComplete="one-time-code" autoFocus maxLength={14} value={code} onChange={(e) => setCode(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
      <button type="submit" disabled={busy || !password || (askEmail && !email)} className={primaryClass}>
        {busy ? "Verificando..." : submitLabel}
      </button>
    </form>
  );
}
