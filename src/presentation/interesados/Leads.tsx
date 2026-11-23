"use client";

import { useLeadsViewModel } from "./LeadsViewModel";
import KanbanBoard from "./components/KanbanBoard";
import LeadTable from "./components/LeadTable";
import LeadDetailPanel from "./components/LeadDetailPanel";
import LeadForm from "./components/LeadForm";
import LeadFilters from "./components/LeadFilters";
import ColumnEditor from "./components/ColumnEditor";
import ChannelFilter from "./components/ChannelFilter";
import { useConfirm, useToast } from "@/presentation/common/dialogs";

export default function Leads() {
  const confirmDialog = useConfirm();
  const toast = useToast();
  const { state, actions } = useLeadsViewModel();

  if (!state.loaded) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-sm text-ink-3">Cargando pipeline...</p>
      </div>
    );
  }

  return (
    <div className="leads-module flex h-full flex-col">
      {/* Cifras del embudo */}
      <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-line px-4 py-3 sm:grid-cols-3 xl:grid-cols-6">
        <KpiTile label="Interesados" value={state.stats.total} />
        <KpiTile label="En proceso" value={state.stats.inProcess} />
        <KpiTile label="Ganados" value={state.stats.wonCount} sub={formatMoney(state.stats.wonBudget)} tone="success" />
        <KpiTile label="Perdidos" value={state.stats.lostCount} tone="danger" />
        <KpiTile label="Llegan a paciente" value={`${state.stats.conversionRate}%`} />
        <KpiTile label="En el embudo" value={formatMoney(state.stats.totalBudget)} />
      </div>

      {/* Canales y acciones */}
      <div className="flex shrink-0 flex-col gap-2 px-4 pt-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          <ChannelFilter
            selected={state.filters.channel}
            counts={state.stats.byChannel}
            onChange={(channel) =>
              actions.setFilters((prev) => ({ ...prev, channel }))
            }
          />
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-line bg-surface-2 p-0.5" role="group" aria-label="Vista">
            {(["kanban", "table"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={state.viewMode === mode}
                onClick={() => actions.setViewMode(mode)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  state.viewMode === mode ? "bg-surface text-ink shadow-sm ring-1 ring-line" : "text-ink-2 hover:text-ink"
                }`}
              >
                {mode === "kanban" ? "Tablero" : "Tabla"}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => actions.setShowColumnEditor(true)}
            className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink-2 transition hover:bg-surface-2 hover:text-ink"
          >
            Etapas
          </button>

          <button
            type="button"
            onClick={actions.openCreateForm}
            className="rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent shadow-sm transition hover:bg-accent-strong"
          >
            + Agregar interesado
          </button>
        </div>
      </div>

      {/* Seguimientos pendientes */}
      {state.followUps.length > 0 && (
        <div className="mx-4 mt-3 flex shrink-0 items-center gap-2 overflow-hidden rounded-2xl border border-line bg-warning-soft px-3 py-2">
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-warning" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          <span className="shrink-0 text-xs font-semibold text-warning">
            {state.followUps.length} seguimiento{state.followUps.length > 1 ? "s" : ""} pendiente{state.followUps.length > 1 ? "s" : ""}
          </span>
          <div className="flex min-w-0 gap-1.5 overflow-x-auto">
            {state.followUps.slice(0, 5).map((f) => (
              <button
                key={f.id} type="button"
                onClick={() => actions.setSelectedLeadId(f.id)}
                className="shrink-0 rounded-full bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-2 shadow-sm ring-1 ring-line transition hover:text-ink"
              >
                {f.name}
                <span className="ml-1 tabular-nums text-warning">{new Date(f.followUpDate).toLocaleDateString("es-CL", { day: "numeric", month: "short" })}</span>
              </button>
            ))}
            {state.followUps.length > 5 && <span className="self-center text-[11px] text-warning">+{state.followUps.length - 5}</span>}
          </div>
        </div>
      )}

      {/* Filtros */}
      <div className="shrink-0 px-4 pt-3">
        <LeadFilters
          filters={state.filters} columns={state.columns}
          tags={state.tags} doctors={state.doctors}
          onFiltersChange={actions.setFilters}
          onExport={actions.exportData} onImport={actions.importData}
        />
      </div>

      {/* Main content */}
      <div className="relative min-h-0 flex-1 px-3 pt-1">
        {state.viewMode === "kanban" ? (
          <KanbanBoard
            columns={state.columns} leads={state.leads}
            onLeadClick={(id) => actions.setSelectedLeadId(id)}
            onMove={actions.moveLead}
            onShowTable={() => actions.setViewMode("table")}
            onArchive={actions.archiveLead} onDelete={actions.deleteLead}
          />
        ) : (
          <LeadTable
            leads={state.leads} columns={state.columns} doctors={state.doctors} sort={state.sort}
            onLeadClick={(id) => actions.setSelectedLeadId(id)}
            onArchive={actions.archiveLead} onDelete={actions.deleteLead} onSort={actions.toggleSort}
          />
        )}

        {state.selectedLead && (
          <LeadDetailPanel
            lead={state.selectedLead} columns={state.columns} doctors={state.doctors}
            onClose={() => actions.setSelectedLeadId(null)}
            onEdit={() => actions.openEditForm(state.selectedLead!.id)}
            onDelete={() => { actions.deleteLead(state.selectedLead!.id); actions.setSelectedLeadId(null); }}
            onArchive={() => { actions.archiveLead(state.selectedLead!.id); actions.setSelectedLeadId(null); }}
            onConvert={async () => {
              if (!(await confirmDialog({ title: "Convertir lead en paciente", message: "Se creara un nuevo registro de paciente.", confirmLabel: "Convertir" }))) return;
              const res = await actions.convertLead(state.selectedLead!.id);
              if (res.ok) toast({ message: "Listo: ahora es paciente.", tone: "success" });
            }}
            onMoveLead={actions.moveLead}
            onAddNote={actions.addNote}
            onAddMessage={actions.addMessage}
          />
        )}
      </div>

      {state.showLeadForm && (
        <LeadForm
          lead={state.editingLead} columns={state.columns} tags={state.tags} doctors={state.doctors}
          onSave={(data) => {
            if (state.editingLeadId) actions.updateLead(state.editingLeadId, data);
            else actions.createLead(data);
          }}
          onClose={() => actions.setShowLeadForm(false)}
        />
      )}

      {state.showColumnEditor && (
        <ColumnEditor
          columns={state.columns}
          onAdd={actions.addColumn} onUpdate={actions.updateColumn} onDelete={actions.deleteColumn} onReorder={actions.reorderColumns}
          onClose={() => actions.setShowColumnEditor(false)}
        />
      )}
    </div>
  );
}

const formatMoney = (value: number) => `$${value.toLocaleString("es-CL")}`;

function KpiTile({ label, value, sub, tone }: { label: string; value: string | number; sub?: string; tone?: "success" | "danger" }) {
  const color = tone === "success" ? "text-success" : tone === "danger" ? "text-danger" : "text-ink";
  return (
    <div className="rounded-2xl border border-line bg-surface-2/60 px-3.5 py-2.5">
      <p className="text-[11px] font-medium text-ink-3">{label}</p>
      <p className={`mt-0.5 font-display text-lg font-bold tabular-nums leading-tight ${color}`}>{value}</p>
      {sub ? <p className="text-[11px] tabular-nums text-ink-3">{sub}</p> : null}
    </div>
  );
}
