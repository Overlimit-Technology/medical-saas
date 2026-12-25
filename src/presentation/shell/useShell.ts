"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { modulesFor, mobileTabsFor, type AccessContext } from "@/lib/navigation";
import { profileMenu, readMenu, type MenuLayout } from "@/lib/menu";
import { normalizePermissions } from "@/lib/permissions";
import type { ShellSummary } from "@/server/shell/ShellService";

export type ShellProfile = {
  role: "ADMIN" | "SECRETARY" | "DOCTOR";
  isSuperAdmin: boolean;
  permissions: string[];
  firstName: string;
  lastName: string;
  email: string;
  image: string | null;
  /** Sesión 8: perfil (cargo) de la persona en esta sede. */
  accessProfile: { id: string; name: string; homeVariant: string; hiddenModules: string[]; menuLayout?: unknown } | null;
  /** Menú propio en esta sede; null = el inicial de su cargo. */
  menuLayout: MenuLayout | null;
};

export type ShellClinic = { id: string; name: string; city?: string | null };

/** Evento para pedir que la barra lateral recargue sus contadores (p. ej. después de cobrar). */
export const SHELL_REFRESH_EVENT = "zs-shell-refresh";
export const refreshShell = () => window.dispatchEvent(new Event(SHELL_REFRESH_EVENT));

/** Se había cerrado la sesión y la persona volvió a entrar sin salir de la pantalla: lo que falló se puede reintentar. */
export const SESSION_BACK_EVENT = "zensya:session-back";

export const ROLE_LABEL: Record<string, string> = { ADMIN: "Administrador", SECRETARY: "Secretaria", DOCTOR: "Profesional" };

/** Datos de la estructura base: perfil, sedes, menú visible y contadores (se refrescan cada minuto). */
export function useShell() {
  const [profile, setProfile] = useState<ShellProfile | null>(null);
  const [profileError, setProfileError] = useState(false);
  const [clinics, setClinics] = useState<ShellClinic[]>([]);
  const [activeClinicId, setActiveClinicId] = useState<string | null>(null);
  const [summary, setSummary] = useState<ShellSummary | null>(null);

  const loadProfile = useCallback(async () => {
    try {
      const [me, my] = await Promise.all([fetch("/api/profile/me", { cache: "no-store" }), fetch("/api/clinics/my", { cache: "no-store" })]);
      const meJson = await me.json();
      if (!me.ok || !meJson.ok) throw new Error(meJson.error);
      const p = meJson.item;
      setProfile({
        role: p.role,
        isSuperAdmin: p.isSuperAdmin === true,
        permissions: normalizePermissions(p.permissions),
        firstName: p.firstName,
        lastName: p.lastName,
        email: p.email,
        image: p.image ?? null,
        accessProfile: p.accessProfile ?? null,
        menuLayout: readMenu(p.menuLayout),
      });
      setProfileError(false);
      const myJson = await my.json().catch(() => null);
      if (myJson?.ok) {
        setClinics(myJson.items ?? []);
        setActiveClinicId(myJson.activeClinicId ?? null);
      }
    } catch {
      setProfileError(true);
    }
  }, []);

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetch("/api/shell/summary", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.ok) setSummary(json);
    } catch {
      // Sin contadores la navegación sigue funcionando.
    }
  }, []);

  useEffect(() => {
    void loadProfile();
    void loadSummary();
    const onFocus = () => void loadSummary();
    const onRefresh = () => void loadSummary();
    const onProfile = () => void loadProfile();
    const timer = window.setInterval(() => void loadSummary(), 60_000);
    window.addEventListener("focus", onFocus);
    window.addEventListener(SHELL_REFRESH_EVENT, onRefresh);
    window.addEventListener("profile-updated", onProfile);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(SHELL_REFRESH_EVENT, onRefresh);
      window.removeEventListener("profile-updated", onProfile);
    };
  }, [loadProfile, loadSummary]);

  // Mientras la app está abierta, los avisos que ya tocan («2 horas antes», abonos vencidos…) salen a su hora.
  useEffect(() => {
    const check = () => {
      const hour = new Date().getHours();
      // De noche no se avisa a nadie, y una pestaña olvidada no mantiene despierta la base.
      if (hour >= 7 && hour < 22) void fetch("/api/avisos/al-dia", { method: "POST", keepalive: true }).catch(() => undefined);
    };
    const first = window.setTimeout(check, 15_000 + Math.random() * 15_000);
    const timer = window.setInterval(check, 5 * 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);

  /** El menú inicial de la persona (el de su cargo) y el que usa hoy. */
  const initialMenu = useMemo(() => profileMenu(profile?.accessProfile), [profile]);
  const menu = profile?.menuLayout ?? initialMenu;
  const incidents = summary?.incidentsEnabled === true;
  const dictation = summary?.dictationEnabled === true;
  const ctx: AccessContext | null = useMemo(
    () => (profile ? { role: profile.role, permissions: profile.permissions, isSuperAdmin: profile.isSuperAdmin, hiddenModules: menu.hidden, incidentsEnabled: incidents, dictationEnabled: dictation } : null),
    [profile, menu, incidents, dictation],
  );
  // Todo lo que la persona puede abrir, aunque lo haya ocultado: ocultar algo del menú no quita funciones.
  const modules = useMemo(() => (ctx ? modulesFor({ ...ctx, hiddenModules: [] }) : []), [ctx]);
  const tabs = useMemo(() => (ctx ? mobileTabsFor(ctx) : []), [ctx]);
  const activeClinic = clinics.find((c) => c.id === activeClinicId) ?? null;

  /** Guarda el menú propio (null = volver al inicial). Lanza un error en palabras simples si no se pudo. */
  const saveMenu = useCallback(async (next: MenuLayout | null) => {
    const res = await fetch("/api/menu", next ? { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) } : { method: "DELETE" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!res?.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar tu menú. Revisa tu conexión e intenta de nuevo.");
    setProfile((p) => (p ? { ...p, menuLayout: next } : p));
  }, []);

  const changeClinic = useCallback(async (clinicId: string) => {
    const res = await fetch("/api/clinics/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clinicId }),
    });
    const json = await res.json().catch(() => null);
    window.location.assign(json?.redirectTo ?? "/inicio");
  }, []);

  return { profile, profileError, retryProfile: loadProfile, clinics, activeClinic, modules, tabs, summary, ctx, menu, initialMenu, saveMenu, changeClinic };
}

export type Shell = ReturnType<typeof useShell>;

/**
 * El armazón (perfil, sedes, menú y contadores) compartido con las pantallas: así el CRM y su barra
 * leen lo mismo que el menú, sin pedirlo otra vez a la API.
 */
export const ShellContext = createContext<Shell | null>(null);
export const useShellContext = () => useContext(ShellContext);
