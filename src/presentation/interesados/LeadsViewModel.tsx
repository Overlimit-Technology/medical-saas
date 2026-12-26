"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Lead, LeadChannel, LeadPriority, LeadNote, LeadMessage, LeadActivity, DoctorOption } from "@/domain/leads/entities/Lead";
import type { LeadPipeline, PipelineColumn } from "@/domain/leads/entities/Pipeline";
import { useAlert } from "@/presentation/common/dialogs";
import { computeLeadStats, matchesQuick, QUICK_FILTERS, stageKindOf, type QuickFilter } from "./leadInsights";

export type ViewMode = "kanban" | "table";

export type LeadFilters = {
  search: string;
  channel: LeadChannel | "";
  sector: string;
  columnId: string;
  priority: LeadPriority | "";
  tag: string;
  doctorId: string;
};

export const EMPTY_FILTERS: LeadFilters = { search: "", channel: "", sector: "", columnId: "", priority: "", tag: "", doctorId: "" };

export type LeadFormData = {
  name: string;
  company: string;
  channel: LeadChannel;
  phone: string;
  email: string;
  sector: string;
  columnId: string;
  priority: LeadPriority;
  estimatedBudget: string;
  mainNote: string;
  tags: string[];
  assignedDoctorId: string;
  followUpDate: string;
};

export type FollowUpAlert = {
  id: string;
  name: string;
  phone: string;
  followUpDate: string;
  columnId: string;
};

export type SortConfig = {
  key: string;
  dir: "asc" | "desc";
};

/** El último cambio de etapa: la tarjeta o la fila que lo recibió late con el color de su nueva etapa. */
export type RecentMove = { id: string; seq: number };

type ApiResult = { ok: boolean; error?: string };

async function api<T = unknown>(url: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", cache: "no-store", ...opts });
  return res.json() as Promise<T>;
}

/** Si no se pudo guardar, quien llama deja el formulario abierto con lo escrito. */
export type SaveResult = { ok: boolean; error?: string };

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// Preferencias de la vista (solo en este navegador). pipelineId: el último embudo abierto.
const PREFS_KEY = "zs-interesados-vista";
type Prefs = { viewMode: ViewMode; collapsed: string[]; pipelineId: string | null };
const DEFAULT_PREFS: Prefs = { viewMode: "kanban", collapsed: [], pipelineId: null };

function readPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw) as Partial<Prefs>;
    return {
      viewMode: p.viewMode === "table" ? "table" : "kanban",
      collapsed: Array.isArray(p.collapsed) ? p.collapsed.filter((x): x is string => typeof x === "string") : [],
      pipelineId: typeof p.pipelineId === "string" ? p.pipelineId : null,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function writePrefs(next: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {}
}

const QUICK_KEYS = QUICK_FILTERS.map((q) => q.key);
const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;
let moveSeq = 0;

export function useLeadsViewModel() {
  const alertDialog = useAlert();
  const [pipelines, setPipelines] = useState<LeadPipeline[]>([]);
  const [allColumns, setColumns] = useState<PipelineColumn[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [followUps, setFollowUps] = useState<FollowUpAlert[]>([]);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [showLeadForm, setShowLeadForm] = useState(false);
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null);
  const [newLeadColumnId, setNewLeadColumnId] = useState<string | null>(null);
  const [showColumnEditor, setShowColumnEditor] = useState(false);
  const [filters, setFilters] = useState<LeadFilters>(EMPTY_FILTERS);
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [dragState, setDragState] = useState<{ leadId: string; fromColumnId: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [sort, setSort] = useState<SortConfig>({ key: "createdAt", dir: "desc" });
  const [recentMove, setRecentMove] = useState<RecentMove | null>(null);
  // "Hace 3 d", "vence hoy": se recalcula cada minuto, no en cada render.
  const [now, setNow] = useState(() => new Date());
  // Interesado pedido por la dirección (?lead=): al cargar, se abre su embudo.
  const focusLeadId = useRef<string | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  // Preferencias guardadas y lo que pide la dirección (?lead=, ?nuevo=1, ?filtro=) desde el inicio del CRM.
  useEffect(() => {
    setPrefs(readPrefs());
    const params = new URLSearchParams(window.location.search);
    const lead = params.get("lead");
    const quick = params.get("filtro") as QuickFilter | null;
    if (lead) {
      setSelectedLeadId(lead);
      focusLeadId.current = lead;
    }
    if (params.get("nuevo") === "1") {
      setEditingLeadId(null);
      setShowLeadForm(true);
    }
    if (quick && QUICK_KEYS.includes(quick)) setQuickFilter(quick);
    if (lead || params.has("nuevo") || params.has("filtro")) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const updatePrefs = useCallback((patch: Partial<Prefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      writePrefs(next);
      return next;
    });
  }, []);

  // --- Load from API ---
  const loadPipeline = useCallback(async () => {
    try {
      const data = await api<{
        ok: boolean;
        pipelines?: LeadPipeline[];
        columns: PipelineColumn[];
        leads: Lead[];
        tags: string[];
        doctors: DoctorOption[];
        followUps: FollowUpAlert[];
      }>("/api/leads/pipeline");
      if (data.ok) {
        setPipelines(data.pipelines ?? []);
        setColumns(data.columns);
        setLeads(data.leads);
        setTags(data.tags);
        setDoctors(data.doctors ?? []);
        setFollowUps(data.followUps ?? []);
        setLoadError(false);
      } else setLoadError(true);
    } catch {
      setLoadError(true);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { loadPipeline(); }, [loadPipeline]);

  // --- Embudo activo ---
  const sortedPipelines = useMemo(() => [...pipelines].sort(byPosition), [pipelines]);
  const defaultPipeline = sortedPipelines.find((p) => p.isDefault) ?? sortedPipelines[0] ?? null;
  const activePipeline = sortedPipelines.find((p) => p.id === prefs.pipelineId) ?? defaultPipeline;
  const activePipelineId = activePipeline?.id ?? null;
  const columnById = useMemo(() => new Map(allColumns.map((c) => [c.id, c])), [allColumns]);
  /** Embudo de una etapa (las etapas sin embudo, solo posibles antes de cargar, van al principal). */
  const pipelineOfColumn = useCallback((columnId: string) => columnById.get(columnId)?.pipelineId ?? defaultPipeline?.id ?? null, [columnById, defaultPipeline]);
  const columnsOf = useCallback(
    (pipelineId: string | null) => allColumns.filter((c) => (c.pipelineId ?? defaultPipeline?.id ?? null) === pipelineId).sort(byPosition),
    [allColumns, defaultPipeline],
  );
  const sortedColumns = useMemo(() => columnsOf(activePipelineId), [columnsOf, activePipelineId]);
  const pipelineLeads = useMemo(() => {
    const ids = new Set(sortedColumns.map((c) => c.id));
    return leads.filter((l) => ids.has(l.columnId));
  }, [leads, sortedColumns]);

  const selectPipeline = useCallback(
    (pipelineId: string) => {
      updatePrefs({ pipelineId });
      setFilters((f) => ({ ...f, columnId: "" }));
    },
    [updatePrefs],
  );

  // Si se pidió un interesado por la dirección y está en otro embudo, se abre ese embudo.
  useEffect(() => {
    const id = focusLeadId.current;
    if (!id || !loaded) return;
    focusLeadId.current = null;
    const lead = leads.find((l) => l.id === id);
    const pid = lead ? pipelineOfColumn(lead.columnId) : null;
    if (pid && pid !== activePipelineId) updatePrefs({ pipelineId: pid });
  }, [loaded, leads, pipelineOfColumn, activePipelineId, updatePrefs]);

  // --- Derived ---
  const selectedLead = useMemo(() => leads.find((l) => l.id === selectedLeadId) ?? null, [leads, selectedLeadId]);
  const editingLead = useMemo(() => leads.find((l) => l.id === editingLeadId) ?? null, [leads, editingLeadId]);
  const sectors = useMemo(() => Array.from(new Set(leads.map((l) => l.sector).filter(Boolean))).sort(), [leads]);
  const kindOf = useMemo(() => new Map(allColumns.map((c) => [c.id, stageKindOf(c)])), [allColumns]);

  const filteredLeads = useMemo(() => {
    return pipelineLeads.filter((lead) => {
      if (lead.archived) return false;
      if (filters.search) {
        const q = filters.search.toLowerCase();
        const match = lead.name.toLowerCase().includes(q) || lead.phone.includes(q) || lead.email.toLowerCase().includes(q) || lead.company.toLowerCase().includes(q);
        if (!match) return false;
      }
      if (filters.channel && lead.channel !== filters.channel) return false;
      if (filters.sector && lead.sector !== filters.sector) return false;
      if (filters.columnId && lead.columnId !== filters.columnId) return false;
      if (filters.priority && lead.priority !== filters.priority) return false;
      if (filters.tag && !lead.tags.includes(filters.tag)) return false;
      if (filters.doctorId && lead.assignedDoctorId !== filters.doctorId) return false;
      if (!matchesQuick(lead, quickFilter, kindOf.get(lead.columnId) ?? "open", now)) return false;
      return true;
    });
  }, [pipelineLeads, filters, quickFilter, kindOf, now]);

  const sortedLeads = useMemo(() => {
    const sorted = [...filteredLeads];
    const stageIndex = new Map(sortedColumns.map((c, i) => [c.id, i]));
    sorted.sort((a, b) => {
      let av: string | number | null = null;
      let bv: string | number | null = null;
      switch (sort.key) {
        case "name": av = a.name.toLowerCase(); bv = b.name.toLowerCase(); break;
        case "phone": av = a.phone; bv = b.phone; break;
        case "channel": av = a.channel; bv = b.channel; break;
        case "priority": { const o = { urgent: 0, high: 1, medium: 2, low: 3 }; av = o[a.priority]; bv = o[b.priority]; break; }
        case "stage": av = stageIndex.get(a.columnId) ?? 99; bv = stageIndex.get(b.columnId) ?? 99; break;
        case "budget": av = a.estimatedBudget ?? 0; bv = b.estimatedBudget ?? 0; break;
        case "followUp": av = a.followUpDate ?? "9999"; bv = b.followUpDate ?? "9999"; break;
        case "createdAt": av = a.createdAt; bv = b.createdAt; break;
        case "sector": av = a.sector; bv = b.sector; break;
        default: av = a.createdAt; bv = b.createdAt;
      }
      if (av === null || bv === null) return 0;
      if (av < bv) return sort.dir === "asc" ? -1 : 1;
      if (av > bv) return sort.dir === "asc" ? 1 : -1;
      return 0;
    });
    return sorted;
  }, [filteredLeads, sort, sortedColumns]);

  // --- Stats (del embudo activo) ---
  const insights = useMemo(() => computeLeadStats(sortedColumns, pipelineLeads, now), [sortedColumns, pipelineLeads, now]);
  const stats = useMemo(
    () => ({
      total: insights.total,
      inProcess: insights.open,
      wonCount: insights.wonCount,
      lostCount: insights.lostCount,
      conversionRate: insights.conversionRate,
      totalBudget: insights.totalBudget,
      wonBudget: insights.wonBudget,
      byChannel: insights.byChannel,
    }),
    [insights]
  );
  /** Interesados abiertos por embudo (para el selector de embudos). */
  const openByPipeline = useMemo(() => {
    const out: Record<string, number> = {};
    for (const l of leads) {
      if (l.archived || (kindOf.get(l.columnId) ?? "open") !== "open") continue;
      const pid = pipelineOfColumn(l.columnId);
      if (pid) out[pid] = (out[pid] ?? 0) + 1;
    }
    return out;
  }, [leads, kindOf, pipelineOfColumn]);

  // --- Lead CRUD ---
  const createLead = useCallback(async (data: LeadFormData): Promise<SaveResult> => {
    const body = {
      name: data.name, company: data.company, channel: data.channel,
      phone: data.phone, email: data.email, sector: data.sector,
      columnId: data.columnId || sortedColumns[0]?.id || "",
      priority: data.priority,
      estimatedBudget: data.estimatedBudget ? Number(data.estimatedBudget) : null,
      mainNote: data.mainNote, tags: data.tags,
      assignedDoctorId: data.assignedDoctorId || null,
      followUpDate: data.followUpDate || null,
    };
    const res = await api<{ ok: boolean; item?: Lead; error?: string }>("/api/leads", json("POST", body)).catch(() => null);
    if (!res?.ok || !res.item) return { ok: false, error: res?.error };
    const item = res.item;
    setLeads((prev) => [item, ...prev]);
    setRecentMove({ id: item.id, seq: ++moveSeq });
    const newTags = data.tags.filter((t) => !tags.includes(t));
    if (newTags.length > 0) setTags((prev) => [...prev, ...newTags]);
    setShowLeadForm(false);
    setNewLeadColumnId(null);
    return { ok: true };
  }, [sortedColumns, tags]);

  const updateLead = useCallback(async (leadId: string, data: LeadFormData): Promise<SaveResult> => {
    const body = {
      name: data.name, company: data.company, channel: data.channel,
      phone: data.phone, email: data.email, sector: data.sector,
      columnId: data.columnId, priority: data.priority,
      estimatedBudget: data.estimatedBudget ? Number(data.estimatedBudget) : null,
      mainNote: data.mainNote, tags: data.tags,
      assignedDoctorId: data.assignedDoctorId || null,
      followUpDate: data.followUpDate || null,
    };
    const res = await api<{ ok: boolean; error?: string }>(`/api/leads/${leadId}`, json("PUT", body)).catch(() => null);
    if (!res?.ok) return { ok: false, error: res?.error };
    setLeads((prev) => prev.map((l) => l.id === leadId ? { ...l, ...body, estimatedBudget: body.estimatedBudget, updatedAt: new Date().toISOString() } : l));
    const newTags = data.tags.filter((t) => !tags.includes(t));
    if (newTags.length > 0) setTags((prev) => [...prev, ...newTags]);
    setEditingLeadId(null);
    setShowLeadForm(false);
    return { ok: true };
  }, [tags]);

  const deleteLead = useCallback(async (leadId: string) => {
    const res = await api<{ ok: boolean }>(`/api/leads/${leadId}`, { method: "DELETE" });
    if (res.ok) {
      setLeads((prev) => prev.filter((l) => l.id !== leadId));
      setSelectedLeadId((prev) => (prev === leadId ? null : prev));
    }
  }, []);

  const archiveLead = useCallback(async (leadId: string) => {
    const res = await api<{ ok: boolean }>(`/api/leads/${leadId}/archive`, { method: "POST" });
    if (res.ok) {
      setLeads((prev) => prev.map((l) => l.id === leadId ? { ...l, archived: true } : l));
      setSelectedLeadId((prev) => (prev === leadId ? null : prev));
    }
  }, []);

  const moveLead = useCallback(async (leadId: string, toColumnId: string) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.columnId === toColumnId) return;

    const fromCol = columnById.get(lead.columnId);
    const toCol = columnById.get(toColumnId);

    // Optimistic update with activity
    const newActivity: LeadActivity = {
      id: `temp_${Date.now()}`,
      type: "moved",
      fromValue: fromCol?.name ?? lead.columnId,
      toValue: toCol?.name ?? toColumnId,
      userName: null,
      createdAt: new Date().toISOString(),
    };

    setLeads((prev) => prev.map((l) =>
      l.id === leadId ? { ...l, columnId: toColumnId, updatedAt: new Date().toISOString(), activities: [newActivity, ...l.activities] } : l,
    ));
    setRecentMove({ id: leadId, seq: ++moveSeq });
    await api(`/api/leads/${leadId}`, json("PUT", { columnId: toColumnId }));
  }, [leads, columnById]);

  /** Pasa a otro embudo, a su primera etapa abierta. */
  const moveLeadToPipeline = useCallback(async (leadId: string, pipelineId: string) => {
    const target = columnsOf(pipelineId);
    const first = target.find((c) => stageKindOf(c) === "open") ?? target[0];
    if (first) await moveLead(leadId, first.id);
  }, [columnsOf, moveLead]);

  /** La etapa siguiente en su embudo: la próxima abierta o, desde la última, "Ganado". */
  const nextStageOf = useCallback((leadId: string): PipelineColumn | null => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return null;
    const own = columnsOf(pipelineOfColumn(lead.columnId));
    const open = own.filter((c) => stageKindOf(c) === "open");
    const won = own.find((c) => stageKindOf(c) === "won") ?? null;
    const i = open.findIndex((c) => c.id === lead.columnId);
    if (i < 0) return null;
    return open[i + 1] ?? won;
  }, [leads, columnsOf, pipelineOfColumn]);

  const convertLead = useCallback(async (leadId: string) => {
    const res = await api<{ ok: boolean; patientId?: string; error?: string }>(`/api/leads/${leadId}/convert`, json("POST", {}));
    if (res.ok) {
      // Igual que el servidor: pasa a "Ganado" de su propio embudo (si lo tiene).
      setLeads((prev) => prev.map((l) => {
        if (l.id !== leadId) return l;
        const won = columnsOf(pipelineOfColumn(l.columnId)).find((c) => stageKindOf(c) === "won");
        return { ...l, converted: true, convertedPatientId: res.patientId ?? null, columnId: won?.id ?? l.columnId };
      }));
    }
    return res;
  }, [columnsOf, pipelineOfColumn]);

  // --- Notes ---
  const addNote = useCallback(async (leadId: string, text: string) => {
    const res = await api<{ ok: boolean; item: LeadNote }>(`/api/leads/${leadId}/notes`, json("POST", { text }));
    if (res.ok && res.item) {
      setLeads((prev) => prev.map((l) =>
        l.id === leadId ? { ...l, notes: [res.item, ...l.notes], updatedAt: new Date().toISOString() } : l,
      ));
    }
  }, []);

  // --- Messages ---
  const addMessage = useCallback(async (leadId: string, text: string, direction: "inbound" | "outbound") => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return;
    const res = await api<{ ok: boolean; item: LeadMessage }>(`/api/leads/${leadId}/messages`, json("POST", { text, direction, channel: lead.channel }));
    if (res.ok && res.item) {
      setLeads((prev) => prev.map((l) =>
        l.id === leadId ? { ...l, messages: [...l.messages, res.item], updatedAt: new Date().toISOString() } : l,
      ));
    }
  }, [leads]);

  // --- Column CRUD (siempre del embudo activo) ---
  const addColumn = useCallback(async (name: string, color: string, probability: number | null = null) => {
    const res = await api<{ ok: boolean; item: PipelineColumn }>("/api/leads/columns", json("POST", { name, color, probability, pipelineId: activePipelineId }));
    if (res.ok && res.item) setColumns((prev) => [...prev, res.item]);
  }, [activePipelineId]);

  const updateColumn = useCallback(async (columnId: string, name: string, color: string, probability?: number | null) => {
    const res = await api<{ ok: boolean }>("/api/leads/columns", json("PUT", { id: columnId, name, color, ...(probability !== undefined ? { probability } : {}) }));
    if (res.ok) setColumns((prev) => prev.map((c) => (c.id === columnId ? { ...c, name, color, ...(probability !== undefined ? { probability } : {}) } : c)));
  }, []);

  const deleteColumn = useCallback(async (columnId: string) => {
    const res = await api<ApiResult>(`/api/leads/columns?id=${encodeURIComponent(columnId)}`, { method: "DELETE" });
    if (!res.ok) {
      await alertDialog({ title: "No se pudo eliminar la etapa", message: res.error ?? "Inténtalo de nuevo.", tone: "error" });
      return;
    }
    const same = columnsOf(pipelineOfColumn(columnId)).filter((c) => c.id !== columnId);
    const fallbackId = same[0]?.id || "";
    const position = new Map(same.map((c, i) => [c.id, i]));
    setColumns((prev) => prev.filter((c) => c.id !== columnId).map((c) => (position.has(c.id) ? { ...c, position: position.get(c.id)! } : c)));
    if (fallbackId) setLeads((prev) => prev.map((l) => (l.columnId === columnId ? { ...l, columnId: fallbackId } : l)));
  }, [columnsOf, pipelineOfColumn, alertDialog]);

  const reorderColumns = useCallback(async (reordered: PipelineColumn[]) => {
    const position = new Map(reordered.map((c, i) => [c.id, i]));
    setColumns((prev) => prev.map((c) => (position.has(c.id) ? { ...c, position: position.get(c.id)! } : c)));
    await api("/api/leads/columns/reorder", json("PUT", { orderedIds: reordered.map((c) => c.id) }));
  }, []);

  // --- Embudos ---
  const createPipeline = useCallback(async (name: string, copyFromId: string | null): Promise<ApiResult> => {
    const res = await api<ApiResult & { pipeline?: LeadPipeline; columns?: PipelineColumn[] }>("/api/leads/pipelines", json("POST", { name, copyFromId }));
    if (res.ok && res.pipeline) {
      const created = res.pipeline;
      setPipelines((prev) => [...prev, created]);
      setColumns((prev) => [...prev, ...(res.columns ?? [])]);
      selectPipeline(created.id);
    }
    return res;
  }, [selectPipeline]);

  // D-182: cambio local de un interesado (por ejemplo, tras etiquetar desde la tarjeta) y carpeta de un embudo.
  const patchLeadLocal = useCallback((id: string, patch: Partial<Lead>) => setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l))), []);
  const setPipelineFolder = useCallback(async (pipelineId: string, folder: string | null): Promise<ApiResult> => {
    const res = await api<ApiResult>(`/api/leads/pipelines/${encodeURIComponent(pipelineId)}`, json("PATCH", { folder }));
    if (res.ok) setPipelines((prev) => prev.map((p) => (p.id === pipelineId ? { ...p, folder: folder?.trim() || null } : p)));
    return res;
  }, []);

  const renamePipeline = useCallback(async (pipelineId: string, name: string): Promise<ApiResult> => {
    const res = await api<ApiResult>(`/api/leads/pipelines/${encodeURIComponent(pipelineId)}`, json("PATCH", { name }));
    if (res.ok) setPipelines((prev) => prev.map((p) => (p.id === pipelineId ? { ...p, name } : p)));
    return res;
  }, []);

  const setDefaultPipeline = useCallback(async (pipelineId: string): Promise<ApiResult> => {
    const res = await api<ApiResult>(`/api/leads/pipelines/${encodeURIComponent(pipelineId)}`, json("PATCH", { isDefault: true }));
    if (res.ok) setPipelines((prev) => prev.map((p) => ({ ...p, isDefault: p.id === pipelineId })));
    return res;
  }, []);

  const deletePipeline = useCallback(async (pipelineId: string): Promise<ApiResult> => {
    const res = await api<ApiResult>(`/api/leads/pipelines/${encodeURIComponent(pipelineId)}`, { method: "DELETE" });
    if (res.ok) {
      setPipelines((prev) => prev.filter((p) => p.id !== pipelineId));
      setColumns((prev) => prev.filter((c) => c.pipelineId !== pipelineId));
      if (prefs.pipelineId === pipelineId) updatePrefs({ pipelineId: null });
    }
    return res;
  }, [prefs.pipelineId, updatePrefs]);

  // --- DnD ---
  const startDrag = useCallback((leadId: string, fromColumnId: string) => setDragState({ leadId, fromColumnId }), []);
  const endDrag = useCallback(() => setDragState(null), []);
  const dropOnColumn = useCallback((toColumnId: string) => {
    if (dragState && dragState.fromColumnId !== toColumnId) moveLead(dragState.leadId, toColumnId);
    setDragState(null);
  }, [dragState, moveLead]);

  // --- Export/Import (el embudo activo) ---
  const exportData = useCallback((): string => {
    return JSON.stringify({ version: 1, pipeline: { name: activePipeline?.name ?? null, columns: sortedColumns }, leads: pipelineLeads, tags }, null, 2);
  }, [activePipeline, sortedColumns, pipelineLeads, tags]);

  const importData = useCallback(async (raw: string) => {
    try {
      const data = JSON.parse(raw);
      if (!data.version || !data.pipeline || !Array.isArray(data.leads)) throw new Error("Formato inválido");
      const columnNames = (data.pipeline.columns as { name: string; color: string; position: number }[]).sort((a: { position: number }, b: { position: number }) => a.position - b.position);
      const colIdToIndex: Record<string, number> = {};
      for (const lead of data.leads as { columnId: string }[]) {
        const colIdx = columnNames.findIndex((c: { name: string }, i: number) => {
          const origCols = data.pipeline.columns as { id: string; position: number }[];
          const origCol = origCols.find((oc: { id: string }) => oc.id === lead.columnId);
          return origCol ? origCol.position === i : false;
        });
        colIdToIndex[lead.columnId] = colIdx >= 0 ? colIdx : 0;
      }
      const seedData = {
        columns: columnNames.map((c: { name: string; color: string }, i: number) => ({ name: c.name, color: c.color, position: i })),
        leads: (data.leads as Lead[]).map((l) => ({
          name: l.name, company: l.company, channel: l.channel, phone: l.phone, email: l.email,
          sector: l.sector, columnIndex: colIdToIndex[l.columnId] ?? 0, priority: l.priority,
          estimatedBudget: l.estimatedBudget, mainNote: l.mainNote, tags: l.tags,
          notes: l.notes.map((n) => ({ text: n.text, createdAt: n.createdAt })),
          messages: l.messages.map((m) => ({ text: m.text, direction: m.direction, channel: m.channel, createdAt: m.createdAt })),
          createdAt: l.createdAt, updatedAt: l.updatedAt,
        })),
      };
      const res = await api<{ ok: boolean }>("/api/leads/seed", json("POST", seedData));
      if (res.ok) await loadPipeline();
      else await alertDialog({ title: "Error al importar", message: "No se pudieron importar los datos.", tone: "error" });
    } catch { await alertDialog({ title: "Error al importar", message: "Formato de archivo inválido.", tone: "error" }); }
  }, [loadPipeline, alertDialog]);

  // --- Open forms ---
  const openEditForm = useCallback((leadId: string) => { setEditingLeadId(leadId); setShowLeadForm(true); }, []);
  const openCreateForm = useCallback((columnId?: string) => {
    setEditingLeadId(null);
    setNewLeadColumnId(typeof columnId === "string" ? columnId : null);
    setShowLeadForm(true);
  }, []);
  const closeLeadForm = useCallback(() => { setShowLeadForm(false); setNewLeadColumnId(null); }, []);

  // --- Sort ---
  const toggleSort = useCallback((key: string) => {
    setSort((prev) => prev.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" });
  }, []);

  // --- Vista ---
  const setViewMode = useCallback((viewMode: ViewMode) => updatePrefs({ viewMode }), [updatePrefs]);
  const toggleColumn = useCallback((columnId: string) => {
    setPrefs((prev) => {
      const collapsed = prev.collapsed.includes(columnId) ? prev.collapsed.filter((c) => c !== columnId) : [...prev.collapsed, columnId];
      const next = { ...prev, collapsed };
      writePrefs(next);
      return next;
    });
  }, []);
  const clearFilters = useCallback(() => {
    setFilters(EMPTY_FILTERS);
    setQuickFilter("all");
  }, []);

  const viewMode = prefs.viewMode;

  return {
    state: {
      pipelines: sortedPipelines, activePipeline, openByPipeline,
      columns: sortedColumns,
      allColumns,
      leads: viewMode === "table" ? sortedLeads : filteredLeads,
      pipelineLeads,
      allLeads: leads,
      tags, doctors, followUps,
      viewMode, collapsed: prefs.collapsed,
      selectedLead, selectedLeadId, editingLead, editingLeadId, newLeadColumnId,
      showLeadForm, showColumnEditor, filters, quickFilter, dragState, loaded, loadError, stats, insights, sectors, sort, recentMove, now,
    },
    actions: {
      setViewMode, toggleColumn, setQuickFilter, clearFilters,
      setSelectedLeadId, setShowLeadForm, setShowColumnEditor, setFilters,
      createLead, updateLead, deleteLead, archiveLead, moveLead, moveLeadToPipeline, nextStageOf, convertLead,
      addNote, addMessage, addColumn, updateColumn, deleteColumn, reorderColumns,
      selectPipeline, createPipeline, renamePipeline, setDefaultPipeline, deletePipeline,
      startDrag, endDrag, dropOnColumn, exportData, importData,
      openEditForm, openCreateForm, closeLeadForm, toggleSort, loadPipeline,
      patchLeadLocal, setPipelineFolder,
    },
  };
}

export type LeadsVM = ReturnType<typeof useLeadsViewModel>;
