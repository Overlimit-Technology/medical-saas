"use client";

import { useBoxesViewModel } from "@/presentation/boxes/BoxesViewModel";
import { DeleteIconButton } from "@/presentation/common/DeleteIconButton";

export default function Boxes() {
  const { state, actions } = useBoxesViewModel();

  const {
    filteredItems,
    query,
    canUseBoxes,
    roleLoading,
    loading,
    isModalOpen,
    selected,
    name,
    nameError,
    saving,
    apiError,
    successMessage,
    deleteTarget,
    deleteError,
    totalLabel,
    headerHint,
  } = state;

  const {
    setQuery,
    setName,
    setNameError,
    openCreateModal,
    openEditModal,
    closeModal,
    handleSubmit,
    handleDelete,
    setDeleteTarget,
    dismissDeleteModal,
  } = actions;

  if (roleLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-48 rounded-lg bg-surface-2" />
          <div className="h-64 rounded-2xl bg-surface-2" />
        </div>
      </div>
    );
  }

  if (!canUseBoxes) {
    return (
      <div className="mx-auto max-w-6xl">
        <div className="rounded-2xl border border-warning/30 bg-warning-soft p-6 text-sm text-warning shadow-sm">
          No tienes acceso a esta sección. Redirigiendo...
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      {/* -- Panel principal -- */}
      <div className="rounded-2xl border border-line bg-surface px-6 pb-6 pt-5 shadow-sm">
        {/* Encabezado */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">Boxes</h1>
            <div className="mt-1 flex items-center gap-2">
              <span className="text-xs text-ink-3">{totalLabel}</span>
              {headerHint && (
                <span className="text-xs text-ink-3">&middot; {headerHint}</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar"
                className="w-48 rounded-full border border-line bg-surface-2 py-2 pl-9 pr-4 text-sm outline-none transition-all focus:w-64 focus:border-accent/30 focus:bg-surface focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>
        </div>

        {/* Toolbar */}
        <div className="mt-4 flex items-center gap-2 border-b border-line pb-3">
          <button
            onClick={openCreateModal}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-2 transition-colors hover:border-line hover:bg-surface-2 hover:text-ink"
            aria-label="Nuevo box"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
          </button>
        </div>

        {/* Tabla */}
        <div className="mt-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-[11px] uppercase tracking-wider text-ink-3">
                <th className="px-4 py-3 font-medium">Nombre</th>
                <th className="px-4 py-3 font-medium" />
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td className="px-4 py-8 text-center text-ink-3" colSpan={2}>
                    Cargando boxes...
                  </td>
                </tr>
              )}
              {!loading && filteredItems.length === 0 && !query.trim() && (
                <tr>
                  <td className="px-4 py-8 text-center text-ink-3" colSpan={2}>
                    No hay boxes registrados.
                  </td>
                </tr>
              )}
              {!loading && filteredItems.length === 0 && query.trim() && (
                <tr>
                  <td className="px-4 py-8 text-center text-ink-3" colSpan={2}>
                    No se encontraron boxes con ese criterio.
                  </td>
                </tr>
              )}
              {filteredItems.map((box, idx) => {
                const initial = box.name.charAt(0).toUpperCase();
                return (
                  <tr
                    key={box.id}
                    style={{ animationDelay: `${idx * 25}ms` }}
                    className="animate-card-in group cursor-pointer border-b border-line transition-colors last:border-b-0 hover:bg-surface-2"
                    onClick={() => openEditModal(box)}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-strong">
                          {initial}
                        </div>
                        <span className="font-medium text-ink">{box.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
                        <button
                          className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-line hover:text-ink"
                          onClick={() => openEditModal(box)}
                        >
                          Editar
                        </button>
                        <DeleteIconButton
                          ariaLabel={`Eliminar ${box.name}`}
                          onClick={() => setDeleteTarget(box)}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* -- Modal: Crear / Editar box -- */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={closeModal} />
          <div className="relative w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl shadow-slate-900/10 animate-modal-in">
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-surface-2">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-ink"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></svg>
            </div>

            <h2 className="text-lg font-semibold text-ink">
              {selected ? "Editar box" : "Nuevo box"}
            </h2>
            <p className="mt-1 text-xs text-ink-2">
              {selected
                ? "Modifica el nombre del box."
                : "Agrega un nuevo box o sala de atención."}
            </p>

            <form onSubmit={handleSubmit} className="mt-5 grid gap-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Nombre</label>
                <input
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (nameError) setNameError(null);
                  }}
                  placeholder="Ej: Box 1"
                  className={`w-full rounded-xl border bg-surface-2 px-3 py-2.5 text-sm transition-colors focus:bg-surface focus:outline-none focus:ring-2 focus:ring-blue-100 ${nameError ? "border-danger/30 focus:border-danger focus:ring-rose-100" : "border-line focus:border-accent"}`}
                />
                {nameError && <p className="mt-1 text-[11px] text-danger">{nameError}</p>}
              </div>

              {apiError && (
                <div className="animate-fade-in rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
                  {apiError}
                </div>
              )}

              <div className="mt-2 flex gap-3">
                <button type="button" onClick={closeModal} className="flex-1 rounded-full border border-line py-2.5 text-sm font-medium text-ink-2 transition-colors hover:border-line hover:text-ink">
                  Cancelar
                </button>
                <button type="submit" disabled={saving || !name.trim()} className="flex-1 rounded-full bg-accent py-2.5 text-sm font-semibold text-on-accent transition-all hover:bg-accent hover:shadow-lg hover:shadow-slate-900/20 disabled:cursor-not-allowed disabled:bg-ink-3 disabled:shadow-none">
                  {saving ? "Guardando..." : selected ? "Actualizar" : "Guardar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* -- Toast de éxito -- */}
      {successMessage && (
        <div className="animate-fade-in fixed bottom-6 right-6 z-50 rounded-2xl bg-success px-4 py-3 text-sm font-medium text-white shadow-lg shadow-emerald-500/30">
          {successMessage}
        </div>
      )}

      {/* -- Modal: Eliminar box -- */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={dismissDeleteModal} />
          <div className="relative w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl shadow-slate-900/10 animate-modal-in">
            <h3 className="text-lg font-semibold text-ink">Eliminar box</h3>
            <p className="mt-2 text-sm text-ink-2">
              ¿Estás seguro de eliminar el box <span className="font-medium text-ink">{deleteTarget.name}</span>?
              Esta acción no se puede deshacer.
            </p>
            {deleteError && (
              <div className="mt-4 animate-fade-in rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
                {deleteError}
              </div>
            )}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button onClick={dismissDeleteModal} className="rounded-full border border-line px-4 py-2.5 text-sm font-medium text-ink-2 transition-colors hover:border-line hover:text-ink">
                Cancelar
              </button>
              <button onClick={handleDelete} className="rounded-full bg-danger px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-danger hover:shadow-lg hover:shadow-rose-500/20">
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
