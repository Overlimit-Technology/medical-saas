"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, UserRound, Users, PackageMinus } from "lucide-react";
import { openLowStock } from "@/presentation/inventory/api";
import { CommandPalette, type CommandItem } from "@/presentation/ui";
import { destinationsFor } from "@/lib/destinations";
import { screenIcon } from "./screenIcons";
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
  const { profile } = shell;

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
    // Todas las pantallas y acciones que la persona puede abrir, estén o no en su menú.
    if (ctx)
      destinationsFor(ctx).forEach((d) =>
        list.push({
          id: `s-${d.href}`,
          group: d.section === "Menú" ? "Pantallas" : d.section,
          label: d.label,
          hint: d.description,
          keywords: d.keywords,
          icon: screenIcon(d.icon),
          onSelect: go(d.href),
        }),
      );
    // Cualquiera del equipo puede avisar, tenga o no el permiso de inventario.
    list.push({ id: "low-stock", group: "Acciones", label: "Se está acabando un insumo", hint: "Avisar a quien hace los pedidos", keywords: "guantes alcohol gasa falta acaba stock inventario pedir insumo", icon: PackageMinus, onSelect: openLowStock });
    return list;
  }, [results, profile]);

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
