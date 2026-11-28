"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, CalendarPlus, CreditCard, UserPlus, UserRound, Users } from "lucide-react";
import { CommandPalette, type CommandItem } from "@/presentation/ui";
import { hasPermission } from "@/lib/permissions";
import { iconFor } from "./icons";
import { chileShortDate, chileTime } from "./format";
import type { useShell } from "./useShell";

type SearchResult = {
  patients: { id: string; name: string; run: string; href: string | null }[];
  appointments: { id: string; startAt: string; patientName: string; doctorName: string; href: string }[];
  leads: { id: string; name: string; channel: string; href: string }[];
};

const go = (href: string) => () => window.location.assign(href);

/** Buscador Ctrl/⌘ + K: pantallas y acciones del menú de la persona + pacientes, citas e interesados de su sede. */
export default function GlobalSearch({ shell, open, onOpenChange }: { shell: ReturnType<typeof useShell>; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [results, setResults] = useState<{ q: string; data: SearchResult } | null>(null);
  const timer = useRef<number | null>(null);
  const { profile, modules } = shell;

  useEffect(() => {
    if (!open) setResults(null);
  }, [open]);

  const onQueryChange = (q: string) => {
    if (timer.current) window.clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setResults(null);
      return;
    }
    timer.current = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { cache: "no-store" });
        const json = await res.json();
        if (res.ok && json.ok) setResults({ q, data: json });
      } catch {
        // Si falla, quedan las pantallas y acciones.
      }
    }, 200);
  };

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];
    const ctx = profile ? { role: profile.role, permissions: profile.permissions, isSuperAdmin: profile.isSuperAdmin } : null;
    if (results) {
      const k = results.q; // los resultados ya vienen filtrados por el servidor
      results.data.patients.forEach((p) =>
        list.push({
          id: `p-${p.id}`,
          group: "Pacientes",
          label: p.name,
          hint: p.run,
          keywords: `${k} ${p.run.replace(/[^0-9kK]/g, "")}`,
          icon: UserRound,
          onSelect: p.href ? go(p.href) : () => undefined,
        }),
      );
      results.data.appointments.forEach((a) =>
        list.push({
          id: `a-${a.id}`,
          group: "Citas",
          label: `${a.patientName} · ${chileShortDate(a.startAt)} ${chileTime(a.startAt)}`,
          hint: a.doctorName,
          keywords: k,
          icon: CalendarClock,
          onSelect: go(a.href),
        }),
      );
      results.data.leads.forEach((l) =>
        list.push({ id: `l-${l.id}`, group: "Interesados", label: l.name, hint: l.channel, keywords: k, icon: Users, onSelect: go(l.href) }),
      );
    }
    if (ctx) {
      if (hasPermission(ctx.role, ctx.permissions, "AGENDA", ctx.isSuperAdmin) && ctx.role !== "DOCTOR")
        list.push({ id: "x-cita", group: "Acciones", label: "Agendar una cita", keywords: "nueva cita reservar hora", icon: CalendarPlus, onSelect: go("/agenda") });
      if (modules.some((m) => m.key === "caja"))
        list.push({ id: "x-cobrar", group: "Acciones", label: "Cobrar", keywords: "pago caja boleta", icon: CreditCard, onSelect: go("/caja") });
      if (hasPermission(ctx.role, ctx.permissions, "PATIENTS", ctx.isSuperAdmin))
        list.push({ id: "x-paciente", group: "Acciones", label: "Agregar un paciente", keywords: "nuevo paciente crear", icon: UserPlus, onSelect: go("/pacientes") });
      if (modules.some((m) => m.key === "interesados"))
        list.push({ id: "x-interesado", group: "Acciones", label: "Nuevo interesado", keywords: "lead crm prospecto agregar", icon: UserPlus, onSelect: go("/crm/interesados?nuevo=1") });
    }
    modules.forEach((m) =>
      // Las secciones del CRM van en su propio grupo: así se sabe que abrirlas cambia el menú al del CRM.
      list.push({ id: `s-${m.key}`, group: m.workspace === "crm" ? "CRM" : "Pantallas", label: m.label, hint: m.description, icon: iconFor(m.icon), onSelect: go(m.href) }),
    );
    return list;
  }, [results, modules, profile]);

  return (
    <CommandPalette
      items={items}
      open={open}
      onOpenChange={onOpenChange}
      onQueryChange={onQueryChange}
      placeholder="Busca un paciente (nombre o RUT), una cita o una pantalla"
    />
  );
}
