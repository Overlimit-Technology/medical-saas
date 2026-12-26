"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BUILTIN_LISTS,
  LIFECYCLE_LABEL,
  matchesContact,
  type CallOutcome,
  type ContactDTO,
  type ContactFilters,
  type Lifecycle,
} from "@/lib/crm/contacts";
import { chileDateString } from "@/lib/chileTime";
import { ENGAGEMENT_TIER_LABEL } from "@/lib/crm/engagement";
import type { ChannelConsent, ConsentChannel } from "@/lib/crm/contacts";
import { CHANNEL_LABELS, type LeadChannel } from "@/domain/leads/entities/Lead";
import { useToast } from "@/presentation/common/dialogs";
import { buildCsv, downloadText } from "./csv";

export type SavedList = { id: string; name: string; filters: ContactFilters; mine: boolean };

export type ContactsData = {
  contacts: ContactDTO[];
  tags: string[];
  channels: string[];
  /** Comunas registradas en los pacientes (para el filtro de segmentación). */
  cities: string[];
  canPatients: boolean;
  truncated: boolean;
  lists: SavedList[];
};

export type ContactSort = "recent" | "name" | "score" | "created";

type Result = { ok: boolean; error?: string };

async function post<T = Result>(url: string, body: unknown, method = "POST"): Promise<T & Result> {
  try {
    const res = await fetch(url, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await res.json()) as T & Result;
  } catch {
    return { ok: false, error: "Sin conexión. Inténtalo de nuevo." } as T & Result;
  }
}

/** Mismos filtros, sin importar el orden de las claves ni los vacíos. */
const normalize = (f: ContactFilters) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(f)
        .filter(([, v]) => v !== undefined && v !== "" && v !== null && v !== false && !(Array.isArray(v) && v.length === 0))
        .map(([k, v]) => [k, Array.isArray(v) ? [...v].sort() : v] as const)
        .sort((a, b) => a[0].localeCompare(b[0])),
    ),
  );

export function channelLabel(channel: string | null) {
  if (!channel) return "";
  return CHANNEL_LABELS[channel as LeadChannel] ?? channel;
}

export function useContacts() {
  const toast = useToast();
  const [data, setData] = useState<ContactsData | null>(null);
  const [error, setError] = useState(false);
  const [listId, setListId] = useState("todos");
  const [filters, setFilters] = useState<ContactFilters>({});
  const [sort, setSort] = useState<ContactSort>("recent");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/crm/contacts", { credentials: "include", cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error);
      setData({ contacts: json.contacts, tags: json.tags, channels: json.channels, cities: json.cities ?? [], canPatients: json.canPatients, truncated: json.truncated, lists: json.lists });
      setError(false);
      setNow(new Date());
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // ?ciclo=<etapa> (desde el inicio del CRM): abre Contactos filtrado por esa etapa del ciclo de vida.
  useEffect(() => {
    const ciclo = new URLSearchParams(window.location.search).get("ciclo") as Lifecycle | null;
    if (ciclo && ciclo in LIFECYCLE_LABEL) {
      setFilters({ lifecycle: [ciclo] });
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const lists = useMemo(() => [...BUILTIN_LISTS.map((l) => ({ ...l, builtin: true as const, mine: false })), ...(data?.lists ?? []).map((l) => ({ ...l, hint: "", builtin: false as const }))], [data]);
  const currentList = lists.find((l) => l.id === listId) ?? lists[0];
  const dirty = normalize(filters) !== normalize(currentList.filters);

  const selectList = useCallback(
    (id: string) => {
      const l = lists.find((x) => x.id === id);
      if (!l) return;
      setListId(id);
      setFilters({ ...l.filters, q: filters.q });
      setSelected(new Set());
    },
    [lists, filters.q],
  );

  const contacts = useMemo(() => data?.contacts ?? [], [data]);
  const byKey = useMemo(() => new Map(contacts.map((c) => [c.key, c])), [contacts]);

  const filtered = useMemo(() => {
    const out = contacts.filter((c) => matchesContact(c, filters, now));
    const by: Record<ContactSort, (a: ContactDTO, b: ContactDTO) => number> = {
      recent: (a, b) => (b.lastTouchAt ?? b.createdAt).localeCompare(a.lastTouchAt ?? a.createdAt),
      name: (a, b) => a.name.localeCompare(b.name, "es"),
      score: (a, b) => b.score - a.score,
      created: (a, b) => b.createdAt.localeCompare(a.createdAt),
    };
    return out.sort(by[sort]);
  }, [contacts, filters, now, sort]);

  /** Reparto por ciclo de vida de lo que se ve, sin contar el propio filtro de ciclo (para la franja). */
  const lifecycleCounts = useMemo(() => {
    const base = { ...filters, lifecycle: undefined };
    const counts: Record<Lifecycle, number> = { interesado: 0, calificado: 0, paciente: 0, recurrente: 0, inactivo: 0 };
    for (const c of contacts) if (matchesContact(c, base, now)) counts[c.lifecycle] += 1;
    return counts;
  }, [contacts, filters, now]);

  const listCounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const l of lists) out[l.id] = contacts.filter((c) => matchesContact(c, l.filters, now)).length;
    return out;
  }, [lists, contacts, now]);

  const patch = useCallback((keys: string[], fn: (c: ContactDTO) => ContactDTO) => {
    const set = new Set(keys);
    setData((d) => (d ? { ...d, contacts: d.contacts.map((c) => (set.has(c.key) ? fn(c) : c)) } : d));
  }, []);

  // ── Acciones ──────────────────────────────────────────────────────────────

  const toggleSelected = useCallback((key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const selectAll = useCallback((keys: string[], on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  }, []);

  const setChannel = useCallback(
    async (key: string, channel: ConsentChannel, granted: boolean) => {
      const prev = byKey.get(key);
      patch([key], (c) => ({ ...c, channels: { ...c.channels, [channel]: granted } }));
      const res = await post<{ channels: ChannelConsent }>("/api/crm/contacts/channel-consent", { key, channel, granted });
      if (!res.ok) {
        if (prev) patch([key], () => prev);
        toast({ message: res.error ?? "No se pudo guardar el canal.", tone: "error" });
      }
    },
    [byKey, patch, toast],
  );

  const setConsent = useCallback(
    async (key: string, consent: boolean | null) => {
      const prev = byKey.get(key);
      patch([key], (c) => ({ ...c, consent, consentAt: consent === null ? null : new Date().toISOString() }));
      const res = await post<{ consentAt: string | null }>("/api/crm/contacts/consent", { key, consent });
      if (!res.ok) {
        if (prev) patch([key], () => prev);
        toast({ message: res.error ?? "No se pudo guardar si acepta mensajes.", tone: "error" });
      }
    },
    [byKey, patch, toast],
  );

  const changeTags = useCallback(
    async (keys: string[], add: string[], remove: string[]) => {
      if (!keys.length) return false;
      const before = keys.map((k) => byKey.get(k)).filter((c): c is ContactDTO => Boolean(c));
      const minus = new Set(remove);
      patch(keys, (c) => ({ ...c, tags: Array.from(new Set([...c.tags.filter((t) => !minus.has(t)), ...add])) }));
      const res = await post<{ updated: number }>("/api/crm/contacts/tags", { keys, add, remove });
      if (!res.ok) {
        const old = new Map(before.map((c) => [c.key, c]));
        patch(keys, (c) => old.get(c.key) ?? c);
        toast({ message: res.error ?? "No se pudieron cambiar las etiquetas.", tone: "error" });
        return false;
      }
      if (add.length) setData((d) => (d ? { ...d, tags: Array.from(new Set([...d.tags, ...add])).sort((a, b) => a.localeCompare(b)) } : d));
      return true;
    },
    [byKey, patch, toast],
  );

  const saveList = useCallback(
    async (name: string) => {
      const { q: _q, ...rest } = filters;
      void _q;
      const res = await post<{ item: SavedList }>("/api/crm/lists", { name, filters: rest });
      if (!res.ok || !res.item) {
        toast({ message: res.error ?? "No se pudo guardar la lista.", tone: "error" });
        return false;
      }
      setData((d) => (d ? { ...d, lists: [...d.lists, res.item] } : d));
      setListId(res.item.id);
      toast({ message: `Lista «${name}» guardada.`, tone: "success" });
      return true;
    },
    [filters, toast],
  );

  const updateList = useCallback(
    async (id: string) => {
      const { q: _q, ...rest } = filters;
      void _q;
      const res = await post(`/api/crm/lists/${encodeURIComponent(id)}`, { filters: rest }, "PATCH");
      if (!res.ok) return void toast({ message: res.error ?? "No se pudo actualizar la lista.", tone: "error" });
      setData((d) => (d ? { ...d, lists: d.lists.map((l) => (l.id === id ? { ...l, filters: rest } : l)) } : d));
      toast({ message: "Lista actualizada.", tone: "success" });
    },
    [filters, toast],
  );

  const deleteList = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/crm/lists/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "include" })
        .then((r) => r.json() as Promise<Result>)
        .catch(() => ({ ok: false }) as Result);
      if (!res.ok) return void toast({ message: res.error ?? "No se pudo eliminar la lista.", tone: "error" });
      setData((d) => (d ? { ...d, lists: d.lists.filter((l) => l.id !== id) } : d));
      if (listId === id) {
        setListId("todos");
        setFilters((f) => ({ q: f.q }));
      }
    },
    [listId, toast],
  );

  /** CSV de lo que se ve (o de lo seleccionado), sin datos clínicos; el servidor anota la exportación. */
  const exportCsv = useCallback(
    async (rows: ContactDTO[], label: string) => {
      if (!rows.length) return;
      const csv = buildCsv(
        ["Nombre", "Tipo", "En qué va", "Teléfono", "Correo", "Acepta recibir mensajes", "Etiquetas", "Origen", "Etapa", "Interacción", "Último contacto", "Creado"],
        rows.map((c) => [
          c.name,
          c.kind === "patient" ? "Paciente" : "Interesado",
          LIFECYCLE_LABEL[c.lifecycle],
          c.phone,
          c.email,
          c.consent === true ? "Sí" : c.consent === false ? "No" : "Sin respuesta",
          c.tags.join(", "),
          channelLabel(c.channel),
          c.stage ? `${c.stage.pipeline ? `${c.stage.pipeline} · ` : ""}${c.stage.name}` : "",
          `${c.score} (${ENGAGEMENT_TIER_LABEL[c.tier]})`,
          c.lastTouchAt ? chileDateString(new Date(c.lastTouchAt)) : "",
          chileDateString(new Date(c.createdAt)),
        ]),
      );
      downloadText(`contactos-${chileDateString(new Date())}.csv`, csv);
      void post("/api/crm/contacts/export", { count: rows.length, list: label });
      toast({ message: `${rows.length} ${rows.length === 1 ? "contacto exportado" : "contactos exportados"}.`, tone: "success" });
    },
    [toast],
  );

  const importRows = useCallback(
    async (rows: Array<{ name: string; phone?: string; email?: string; channel?: string; tags?: string[] }>) => {
      const res = await post<{ created: number; skipped: Array<{ row: number; reason: string }> }>("/api/crm/contacts/import", { rows });
      if (res.ok) void load();
      return res;
    },
    [load],
  );

  const logCall = useCallback(
    async (key: string, outcome: CallOutcome, note: string, callbackDays: number | null) => {
      const res = await post<{ moved: string | null }>("/api/crm/contacts/call", { key, outcome, note: note || null, callbackDays });
      if (res.ok) {
        patch([key], (c) => ({
          ...c,
          lastTouchAt: new Date().toISOString(),
          stage: c.stage && res.moved ? { ...c.stage, name: res.moved } : c.stage,
        }));
      }
      return res;
    },
    [patch],
  );

  return {
    state: {
      data,
      error,
      loaded: data !== null,
      contacts,
      filtered,
      byKey,
      lists,
      listId,
      currentList,
      listCounts,
      dirty,
      filters,
      sort,
      selected,
      openKey,
      open: openKey ? byKey.get(openKey) ?? null : null,
      lifecycleCounts,
      now,
    },
    actions: {
      load,
      setFilters,
      setSort,
      selectList,
      toggleSelected,
      selectAll,
      clearSelection: () => setSelected(new Set()),
      setOpenKey,
      setConsent,
      setChannel,
      changeTags,
      saveList,
      updateList,
      deleteList,
      exportCsv,
      importRows,
      logCall,
    },
  };
}

export type ContactsVM = ReturnType<typeof useContacts>;
