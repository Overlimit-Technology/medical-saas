"use client";

/**
 * Embudo de interesados: una sola fila de herramientas (buscar, atajos, filtros, vista y "Nuevo") y,
 * debajo, todo el alto para el tablero o la lista. El detalle se abre al costado.
 * El modelo (vm) lo crea Interesados: su cabecera muestra el selector de embudo y las cifras.
 */
import { AlertTriangle } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { btnClass, Skel } from "@/presentation/ui/zs";
import type { LeadsVM } from "./LeadsViewModel";
import ColumnEditor from "./components/ColumnEditor";
import KanbanBoard from "./components/KanbanBoard";
import LeadDetailPanel from "./components/LeadDetailPanel";
import LeadForm from "./components/LeadForm";
import LeadsToolbar from "./components/LeadsToolbar";
import LeadTable from "./components/LeadTable";
import { useState } from "react";
import { CardPanel, LeadsExtrasProvider, ScorePanel, useLeadsExtrasState } from "./extras";

export default function Leads({ vm }: { vm: LeadsVM }) {
  const confirmDialog = useConfirm();
  const toast = useToast();
  const { state, actions } = vm;
  const { setFilters, setViewMode } = actions;
  const extras = useLeadsExtrasState(state.doctors, (id, tags) => actions.patchLeadLocal(id, { tags }));
  const [panel, setPanel] = useState<"score" | "card" | null>(null);

  if (!state.loaded) return <LeadsSkeleton />;

  if (state.loadError && state.allLeads.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-[18px] border border-slate-200/70 bg-white px-6 py-14 text-center">
        <AlertTriangle className="h-7 w-7 text-warning" strokeWidth={1.8} />
        <b className="font-display text-[16px] text-slate-900">No pudimos cargar a tus interesados</b>
        <p className="max-w-sm text-sm text-slate-500">Tus interesados están bien guardados; revisa tu conexión e intenta otra vez.</p>
        <button type="button" onClick={() => void actions.loadPipeline()} className={btnClass("quiet", "sm")}>
          Reintentar
        </button>
      </div>
    );
  }

  return (
    <LeadsExtrasProvider value={extras.value}>
    <div className="leads-module flex h-full min-h-0 flex-col gap-3">
      <LeadsToolbar
        filters={state.filters}
        onFiltersChange={setFilters}
        quickFilter={state.quickFilter}
        quickCounts={state.insights.quickCounts}
        onQuickFilter={actions.setQuickFilter}
        shown={state.leads.length}
        total={state.insights.total}
        onClear={actions.clearFilters}
        columns={state.columns}
        tags={state.tags}
        doctors={state.doctors}
        byChannel={state.insights.byChannel}
        viewMode={state.viewMode}
        onViewMode={setViewMode}
        onAdd={() => actions.openCreateForm()}
        onEditStages={() => actions.setShowColumnEditor(true)}
        onScoring={() => setPanel("score")}
        onCardPrefs={() => setPanel("card")}
        onExport={actions.exportData}
        onImport={actions.importData}
      />

      <div className="relative min-h-0 flex-1">
        {state.viewMode === "kanban" ? (
          <KanbanBoard
            columns={state.columns}
            leads={state.leads}
            collapsed={state.collapsed}
            now={state.now}
            recentMove={state.recentMove}
            onLeadClick={actions.setSelectedLeadId}
            onMove={actions.moveLead}
            onArchive={actions.archiveLead}
            onDelete={actions.deleteLead}
            onToggleColumn={actions.toggleColumn}
            onAddInColumn={actions.openCreateForm}
            onShowTable={() => setViewMode("table")}
          />
        ) : (
          <div key="list" className="zs-in h-full overflow-hidden rounded-[18px] border border-slate-200/70 bg-white">
            <LeadTable
              leads={state.leads}
              columns={state.columns}
              doctors={state.doctors}
              sort={state.sort}
              now={state.now}
              recentMove={state.recentMove}
              onLeadClick={actions.setSelectedLeadId}
              onMove={actions.moveLead}
              onArchive={actions.archiveLead}
              onDelete={actions.deleteLead}
              onSort={actions.toggleSort}
            />
          </div>
        )}

        {state.selectedLead && (
          <LeadDetailPanel
            lead={state.selectedLead}
            columns={state.columns}
            doctors={state.doctors}
            onClose={() => actions.setSelectedLeadId(null)}
            onEdit={() => actions.openEditForm(state.selectedLead!.id)}
            onDelete={() => {
              actions.deleteLead(state.selectedLead!.id);
              actions.setSelectedLeadId(null);
            }}
            onArchive={() => {
              actions.archiveLead(state.selectedLead!.id);
              actions.setSelectedLeadId(null);
            }}
            onConvert={async () => {
              if (!(await confirmDialog({ title: "Convertir en paciente", message: "Se creará un nuevo registro de paciente.", confirmLabel: "Convertir" }))) return;
              const res = await actions.convertLead(state.selectedLead!.id);
              if (res.ok) toast({ message: "Listo: ahora es paciente.", tone: "success" });
            }}
            onMoveLead={actions.moveLead}
            pipelines={state.pipelines}
            pipelineId={state.allColumns.find((c) => c.id === state.selectedLead!.columnId)?.pipelineId ?? state.activePipeline?.id ?? null}
            onMoveToPipeline={actions.moveLeadToPipeline}
            onAddNote={actions.addNote}
            onAddMessage={actions.addMessage}
          />
        )}
      </div>

      {state.showLeadForm && (
        <LeadForm
          key={state.editingLeadId ?? "nuevo"}
          lead={state.editingLead}
          columns={state.columns}
          tags={state.tags}
          doctors={state.doctors}
          defaultColumnId={state.newLeadColumnId}
          onSave={async (data) => {
            const editing = state.editingLeadId;
            const res = editing ? await actions.updateLead(editing, data) : await actions.createLead(data);
            if (res.ok) toast({ message: editing ? "Cambios guardados." : "Interesado agregado.", tone: "success" });
            return res;
          }}
          onClose={actions.closeLeadForm}
        />
      )}

      {state.showColumnEditor && (
        <ColumnEditor
          key={state.activePipeline?.id ?? "embudo"}
          pipeline={state.activePipeline}
          pipelinesCount={state.pipelines.length}
          columns={state.columns}
          onAdd={actions.addColumn}
          onUpdate={actions.updateColumn}
          onDelete={actions.deleteColumn}
          onReorder={actions.reorderColumns}
          onRenamePipeline={(name) => (state.activePipeline ? actions.renamePipeline(state.activePipeline.id, name) : Promise.resolve({ ok: false }))}
          onSetDefault={() => (state.activePipeline ? actions.setDefaultPipeline(state.activePipeline.id) : Promise.resolve({ ok: false }))}
          onDeletePipeline={() => (state.activePipeline ? actions.deletePipeline(state.activePipeline.id) : Promise.resolve({ ok: false }))}
          onClose={() => actions.setShowColumnEditor(false)}
        />
      )}
    </div>
    <ScorePanel open={panel === "score"} rules={extras.rules} leads={state.pipelineLeads} scoreOf={extras.scoreOf} onSaved={extras.setRules} onClose={() => setPanel(null)} />
    <CardPanel open={panel === "card"} prefs={extras.prefs} onChange={extras.setPrefs} onClose={() => setPanel(null)} />
    </LeadsExtrasProvider>
  );
}

/** Mientras carga: la silueta de la barra y de las columnas, no un texto suelto. */
function LeadsSkeleton() {
  return (
    <div className="zs-skel-wrap flex h-full min-h-0 flex-col gap-3" aria-busy="true" aria-label="Cargando interesados">
      <div className="flex items-center gap-2">
        <Skel className="h-9 w-60 rounded-xl" />
        <Skel className="h-7 w-72 rounded-lg" />
        <Skel className="ml-auto h-9 w-40 rounded-xl" />
      </div>
      <div className="flex min-h-0 flex-1 gap-3">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex min-w-[200px] flex-1 flex-col gap-2 rounded-[18px] bg-slate-100/70 p-2.5">
            <Skel className="h-3.5 w-24" />
            {Array.from({ length: 3 - (i % 2) }, (_, j) => (
              <Skel key={j} className="h-[86px] w-full rounded-[14px]" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
