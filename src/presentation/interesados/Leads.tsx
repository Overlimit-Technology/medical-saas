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
      {/* Toolbar */}
      <div className="shrink-0 border-b border-line bg-surface px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[11px] text-ink-3">
              {state.stats.total} interesados &middot; {state.stats.inProcess} en proceso &middot; {state.stats.conversionRate}% llegan a paciente
            </p>
            <div className="hidden items-center gap-3 border-l border-line pl-3 xl:flex">
              <MiniStat label="Ganados" value={state.stats.wonCount} color="text-success" />
              <MiniStat label="Perdidos" value={state.stats.lostCount} color="text-danger" />
              <MiniStat label="En el embudo" value={`$${state.stats.totalBudget.toLocaleString("es-CL")}`} color="text-ink" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
              <button
                type="button"
                onClick={() => actions.setViewMode("kanban")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-all duration-150 ${
                  state.viewMode === "kanban"
                    ? "bg-surface text-ink shadow-sm"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                Tablero
              </button>
              <button
                type="button"
                onClick={() => actions.setViewMode("table")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-all duration-150 ${
                  state.viewMode === "table"
                    ? "bg-surface text-ink shadow-sm"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                Tabla
              </button>
            </div>

            <button
              type="button"
              onClick={() => actions.setShowColumnEditor(true)}
              className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-2 transition hover:bg-surface-2 hover:text-ink"
            >
              Columnas
            </button>

            <button
              type="button"
              onClick={actions.openCreateForm}
              className="rounded-lg bg-accent px-4 py-1.5 text-xs font-medium text-on-accent transition hover:bg-accent-strong"
            >
              + Agregar interesado
            </button>
          </div>
        </div>
      </div>

      {/* Channel filter */}
      <div className="shrink-0 border-b border-line bg-surface-2 px-4 py-2">
        <ChannelFilter
          selected={state.filters.channel}
          counts={state.stats.byChannel}
          onChange={(channel) =>
            actions.setFilters((prev) => ({ ...prev, channel }))
          }
        />
      </div>

      {/* Follow-ups alert */}
      {state.followUps.length > 0 && (
        <div className="shrink-0 border-b border-warning/30 bg-warning-soft px-4 py-2">
          <div className="flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-warning"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            <span className="text-[11px] font-medium text-warning">
              {state.followUps.length} seguimiento{state.followUps.length > 1 ? "s" : ""}
            </span>
            <div className="flex gap-1.5 overflow-x-auto">
              {state.followUps.slice(0, 4).map((f) => (
                <button
                  key={f.id} type="button"
                  onClick={() => actions.setSelectedLeadId(f.id)}
                  className="shrink-0 rounded-full bg-surface px-2.5 py-0.5 text-[10px] font-medium text-warning shadow-sm ring-1 ring-amber-200/60 hover:bg-warning-soft transition"
                >
                  {f.name}
                  <span className="ml-1 tabular-nums text-warning">{new Date(f.followUpDate).toLocaleDateString("es-CL", { day: "numeric", month: "short" })}</span>
                </button>
              ))}
              {state.followUps.length > 4 && <span className="self-center text-[10px] text-warning">+{state.followUps.length - 4}</span>}
            </div>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="shrink-0 px-4 pt-2">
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
            columns={state.columns} leads={state.leads} dragState={state.dragState}
            onLeadClick={(id) => actions.setSelectedLeadId(id)}
            onStartDrag={actions.startDrag} onEndDrag={actions.endDrag} onDropOnColumn={actions.dropOnColumn}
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

function MiniStat({ label, value, color }: { label: string; value: string | number; color?: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className={`text-sm font-semibold tabular-nums ${color ?? "text-ink"}`}>{value}</span>
      <span className="text-[10px] text-ink-3">{label}</span>
    </div>
  );
}
