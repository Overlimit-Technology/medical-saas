"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { modulesFor, mobileTabsFor, type AccessContext } from "@/lib/navigation";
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
  accessProfile: { id: string; name: string; homeVariant: string; hiddenModules: string[] } | null;
};

export type ShellClinic = { id: string; name: string; city?: string | null };

/** Evento para pedir que la barra lateral recargue sus contadores (p. ej. después de cobrar). */
export const SHELL_REFRESH_EVENT = "zs-shell-refresh";
export const refreshShell = () => window.dispatchEvent(new Event(SHELL_REFRESH_EVENT));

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

  const ctx: AccessContext | null = useMemo(
    () =>
      profile
        ? { role: profile.role, permissions: profile.permissions, isSuperAdmin: profile.isSuperAdmin, hiddenModules: profile.accessProfile?.hiddenModules ?? [] }
        : null,
    [profile],
  );
  const modules = useMemo(() => (ctx ? modulesFor(ctx) : []), [ctx]);
  const tabs = useMemo(() => (ctx ? mobileTabsFor(ctx) : []), [ctx]);
  const activeClinic = clinics.find((c) => c.id === activeClinicId) ?? null;

  const changeClinic = useCallback(async (clinicId: string) => {
    const res = await fetch("/api/clinics/select", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clinicId }),
    });
    const json = await res.json().catch(() => null);
    window.location.assign(json?.redirectTo ?? "/inicio");
  }, []);

  return { profile, profileError, retryProfile: loadProfile, clinics, activeClinic, modules, tabs, summary, ctx, changeClinic };
}

export type Shell = ReturnType<typeof useShell>;

/**
 * El armazón (perfil, sedes, menú y contadores) compartido con las pantallas: así el CRM y su barra
 * leen lo mismo que el menú, sin pedirlo otra vez a la API.
 */
export const ShellContext = createContext<Shell | null>(null);
export const useShellContext = () => useContext(ShellContext);
