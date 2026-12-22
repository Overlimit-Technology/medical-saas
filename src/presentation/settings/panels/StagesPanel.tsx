"use client";

import { AlertTriangle } from "lucide-react";
import ColumnEditor from "@/presentation/interesados/components/ColumnEditor";
import PipelineSwitcher from "@/presentation/interesados/components/PipelineSwitcher";
import { useLeadsViewModel } from "@/presentation/interesados/LeadsViewModel";
import { btnClass } from "@/presentation/ui/zs";

/** Etapas de venta: el mismo editor del tablero de Interesados, sin tener que ir a buscarlo. */
export default function StagesPanel() {
  const { state, actions } = useLeadsViewModel();
  const p = state.activePipeline;
  if (!state.loaded) return <p className="text-[13px] text-slate-500">Cargando…</p>;
  if (!p) {
    return (
      <div role="alert" className="flex items-center gap-3 text-[14px] text-slate-700">
        <AlertTriangle className="h-5 w-5 text-warning" /> No pudimos cargar tus etapas.
        <button type="button" onClick={() => void actions.loadPipeline()} className={btnClass("quiet", "sm")}>Reintentar</button>
      </div>
    );
  }
  return (
    <div className="flex max-w-2xl flex-col gap-3">
      <div className="flex items-center gap-2 text-[13px] text-slate-500">
        Estás editando
        <PipelineSwitcher pipelines={state.pipelines} active={p} openByPipeline={state.openByPipeline} onSelect={actions.selectPipeline} onCreate={actions.createPipeline} onManage={() => {}} />
      </div>
      <ColumnEditor
        inline
        key={p.id}
        pipeline={p}
        pipelinesCount={state.pipelines.length}
        columns={state.columns}
        onAdd={actions.addColumn}
        onUpdate={actions.updateColumn}
        onDelete={actions.deleteColumn}
        onReorder={actions.reorderColumns}
        onRenamePipeline={(name) => actions.renamePipeline(p.id, name)}
        onSetDefault={() => actions.setDefaultPipeline(p.id)}
        onDeletePipeline={() => actions.deletePipeline(p.id)}
        onClose={() => {}}
      />
    </div>
  );
}
