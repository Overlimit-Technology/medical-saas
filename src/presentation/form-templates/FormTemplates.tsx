"use client";

import { DeleteIconButton } from "@/presentation/common/DeleteIconButton";
import { useClinicBranding } from "@/presentation/common/useClinicBranding";
import { useMySignature } from "@/presentation/common/useMySignature";
import {
  useFormTemplatesViewModel,
  FIELD_TYPE_LABELS,
  TAB_LABELS,
  TEMPLATE_VARIABLES,
  type FieldType,
  type FormTemplate,
  type TemplateType,
} from "./FormTemplatesViewModel";
import TemplatePreview from "./TemplatePreview";
import DocumentTemplatesTab from "./DocumentTemplatesTab";
import AttentionSchemasTab from "./AttentionSchemasTab";
import { useState } from "react";
import { Select } from "@/presentation/ui";

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
        active
          ? "bg-accent text-on-accent"
          : "text-ink-2 hover:bg-surface-2 hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function SingleTemplateView({
  template,
  loading,
  canEdit,
  onEdit,
  onDelete,
  onCreate,
  tabLabel,
}: {
  template: FormTemplate | null;
  loading: boolean;
  canEdit: boolean;
  onEdit: (t: FormTemplate) => void;
  onDelete: (t: FormTemplate) => void;
  onCreate: () => void;
  tabLabel: string;
}) {
  if (loading) {
    return <div className="py-8 text-center text-sm text-ink-3">Cargando...</div>;
  }

  if (!template) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-surface-2">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-ink-3"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" /></svg>
        </div>
        <p className="text-sm text-ink-2">No hay una plantilla de {tabLabel} configurada.</p>
        {canEdit && (
          <button
            type="button"
            onClick={onCreate}
            className="mt-4 rounded-full bg-accent px-4 py-2 text-sm font-medium text-on-accent transition-colors hover:bg-accent"
          >
            Crear plantilla
          </button>
        )}
        {!canEdit && (
          <p className="mt-2 text-xs text-ink-3">Solo los administradores pueden crear esta plantilla.</p>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-line bg-surface-2 p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-strong">
              {template.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <p className="font-medium text-ink">{template.name}</p>
              {template.description && (
                <p className="text-xs text-ink-3">{template.description}</p>
              )}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-ink-2">
            <span>{template.fields.length} campo{template.fields.length === 1 ? "" : "s"}</span>
            <span>{template._count.clinicalRecords} registro{template._count.clinicalRecords === 1 ? "" : "s"} clínico{template._count.clinicalRecords === 1 ? "" : "s"}</span>
          </div>
          <div className="mt-3 space-y-1">
            {template.fields.slice(0, 5).map((field) => (
              <div key={field.id} className="flex items-center gap-2 text-xs text-ink-2">
                <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-2">
                  {FIELD_TYPE_LABELS[field.fieldType as FieldType] ?? field.fieldType}
                </span>
                <span>{field.label}</span>
                {field.isRequired && <span className="text-danger">*</span>}
              </div>
            ))}
            {template.fields.length > 5 && (
              <p className="text-[11px] text-ink-3">+{template.fields.length - 5} más</p>
            )}
          </div>
        </div>
        {canEdit && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-line hover:text-ink"
              onClick={() => onEdit(template)}
            >
              Editar
            </button>
            <DeleteIconButton
              ariaLabel={`Eliminar ${template.name}`}
              onClick={() => onDelete(template)}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default function FormTemplates() {
  const { state, actions } = useFormTemplatesViewModel();
  const { logoUrl: clinicLogo } = useClinicBranding();
  const { signatureUrl: mySignature } = useMySignature();
  // Pestañas aparte de las plantillas por campos: documentos de texto (PA07) y fichas por especialidad (XC13).
  const [docsTab, setDocsTab] = useState<false | "docs" | "fichas">(false);

  if (state.roleLoading) {
    return (
      <div className="mx-auto w-full max-w-[1400px]">
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-48 rounded-lg bg-surface-2" />
          <div className="h-64 rounded-2xl bg-surface-2" />
        </div>
      </div>
    );
  }

  if (!state.hasAccess) {
    return (
      <div className="mx-auto w-full max-w-[1400px]">
        <div className="rounded-2xl border border-warning/30 bg-warning-soft p-6 text-sm text-warning shadow-sm">
          No tienes acceso a esta sección. Redirigiendo...
        </div>
      </div>
    );
  }

  const tabs: TemplateType[] = ["REPORT", "CONSENT", "ATTENDANCE_CERTIFICATE"];
  const onTab = (tab: TemplateType) => {
    setDocsTab(false);
    actions.setActiveTab(tab);
  };

  return (
    <div className="mx-auto w-full max-w-[1400px]">
      <div className="rounded-2xl border border-line bg-surface px-6 pb-6 pt-5 shadow-sm">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">Plantillas</h1>
            <p className="mt-1 text-xs text-ink-3">
              Gestión de plantillas de fichas clínicas, consentimientos y certificados
            </p>
          </div>
          {state.activeTab === "REPORT" && (
            <div className="relative">
              <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
              <input
                value={state.query}
                onChange={(e) => actions.setQuery(e.target.value)}
                placeholder="Buscar"
                className="w-48 rounded-full border border-line bg-surface-2 py-2 pl-9 pr-4 text-sm outline-none transition-all focus:w-64 focus:border-accent/30 focus:bg-surface focus:ring-2 focus:ring-accent/25"
              />
            </div>
          )}
        </div>

        {/* Tabs */}
        <div className="mt-4 flex items-center gap-1 border-b border-line pb-3">
          {tabs.map((tab) => (
            <TabButton
              key={tab}
              active={!docsTab && state.activeTab === tab}
              onClick={() => onTab(tab)}
            >
              {TAB_LABELS[tab]}
            </TabButton>
          ))}
          <TabButton active={docsTab === "docs"} onClick={() => setDocsTab("docs")}>
            Documentos
          </TabButton>
          {state.role === "ADMIN" && (
            <TabButton active={docsTab === "fichas"} onClick={() => setDocsTab("fichas")}>
              Fichas por especialidad
            </TabButton>
          )}
          {!docsTab && state.activeTab === "REPORT" && (
            <button
              onClick={() => actions.openCreateModalForTab("REPORT")}
              className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-2 transition-colors hover:border-line hover:bg-surface-2 hover:text-ink"
              aria-label="Nueva plantilla de informe"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            </button>
          )}
        </div>

        {/* Tab content */}
        <div className="mt-4">
          {docsTab === "docs" ? <DocumentTemplatesTab role={state.role} userId={state.userId} /> : null}
          {docsTab === "fichas" && state.role === "ADMIN" ? <AttentionSchemasTab /> : null}
          {!docsTab && state.activeTab === "REPORT" && (
            <>
              {state.activeTab === "REPORT" && (
                <div className="mb-3 flex items-center gap-2">
                  <span className="text-xs text-ink-3">{state.totalLabel}</span>
                  {state.headerHint && (
                    <span className="text-xs text-ink-3">&middot; {state.headerHint}</span>
                  )}
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-[11px] uppercase tracking-wider text-ink-3">
                      <th className="px-4 py-3 font-medium">Nombre</th>
                      <th className="px-4 py-3 font-medium">Campos</th>
                      <th className="px-4 py-3 font-medium">Fichas</th>
                      <th className="px-4 py-3 font-medium" />
                    </tr>
                  </thead>
                  <tbody>
                    {state.loading && (
                      <tr>
                        <td className="px-4 py-8 text-center text-ink-3" colSpan={4}>
                          Cargando plantillas...
                        </td>
                      </tr>
                    )}
                    {!state.loading && state.filteredItems.length === 0 && !state.query.trim() && (
                      <tr>
                        <td className="px-4 py-8 text-center text-ink-3" colSpan={4}>
                          No hay plantillas registradas.
                        </td>
                      </tr>
                    )}
                    {!state.loading && state.filteredItems.length === 0 && state.query.trim() && (
                      <tr>
                        <td className="px-4 py-8 text-center text-ink-3" colSpan={4}>
                          No se encontraron plantillas con ese criterio.
                        </td>
                      </tr>
                    )}
                    {state.filteredItems.map((item, idx) => {
                      const initial = item.name.charAt(0).toUpperCase();
                      return (
                        <tr
                          key={item.id}
                          style={{ animationDelay: `${idx * 25}ms` }}
                          className="animate-card-in group cursor-pointer border-b border-line transition-colors last:border-b-0 hover:bg-surface-2"
                          onClick={() => actions.openEditModal(item)}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-strong">
                                {initial}
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-medium text-ink">{item.name}</span>
                                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${item.ownerDoctorId ? "bg-accent-soft text-accent-strong" : "bg-surface-2 text-ink-2"}`}>
                                    {item.ownerDoctorId ? "Privada" : "Global"}
                                  </span>
                                </div>
                                {item.description && (
                                  <p className="text-xs text-ink-3">{item.description}</p>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-ink-2">{item.fields.length}</td>
                          <td className="px-4 py-3 text-ink-2">{item._count.clinicalRecords}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
                              <button
                                className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-line hover:text-ink"
                                onClick={() => actions.openEditModal(item)}
                              >
                                Editar
                              </button>
                              <DeleteIconButton
                                ariaLabel={`Eliminar ${item.name}`}
                                onClick={() => actions.setDeleteTarget(item)}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {!docsTab && state.activeTab === "CONSENT" && (
            <SingleTemplateView
              template={state.consentTemplate}
              loading={state.loading}
              canEdit={state.canEdit}
              onEdit={actions.openEditModal}
              onDelete={actions.setDeleteTarget}
              onCreate={() => actions.openCreateModalForTab("CONSENT")}
              tabLabel={TAB_LABELS.CONSENT}
            />
          )}

          {!docsTab && state.activeTab === "ATTENDANCE_CERTIFICATE" && (
            <SingleTemplateView
              template={state.certificateTemplate}
              loading={state.loading}
              canEdit={state.canEdit}
              onEdit={actions.openEditModal}
              onDelete={actions.setDeleteTarget}
              onCreate={() => actions.openCreateModalForTab("ATTENDANCE_CERTIFICATE")}
              tabLabel={TAB_LABELS.ATTENDANCE_CERTIFICATE}
            />
          )}
        </div>
      </div>

      {/* Create/Edit Modal */}
      {state.isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={actions.closeModal} />
          <div className={`relative w-full ${state.showPreview ? "max-w-6xl" : "max-w-2xl"} max-h-[90vh] overflow-y-auto rounded-2xl bg-surface p-6 shadow-2xl shadow-ink/10 animate-modal-in`}>
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-surface-2">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-ink"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" /></svg>
            </div>

            <h2 className="text-lg font-semibold text-ink">
              {state.selected ? "Editar plantilla" : "Nueva plantilla"}
            </h2>
            {(state.pendingTemplateType || state.selected?.templateType) && state.pendingTemplateType !== "REPORT" && state.selected?.templateType !== "REPORT" && (
              <p className="mt-0.5 text-xs font-medium text-accent-strong">
                {TAB_LABELS[(state.selected?.templateType ?? state.pendingTemplateType) as TemplateType]}
              </p>
            )}
            <p className="mt-1 text-xs text-ink-2">
              {state.selected
                ? state.hasRecords
                  ? "Esta plantilla tiene fichas asociadas. Solo puedes editar nombre y descripción."
                  : "Modifica la plantilla y sus campos."
                : "Crea una nueva plantilla con sus campos."}
            </p>

            <label className="mt-3 flex items-center gap-2 cursor-pointer text-sm text-ink-2">
              <input
                type="checkbox"
                checked={state.showPreview}
                onChange={actions.togglePreview}
                className="rounded"
              />
              Previsualización
            </label>

            <div className={`mt-5 ${state.showPreview ? "flex gap-6 items-start" : ""}`}>
              <form onSubmit={actions.handleSubmit} className={`grid gap-4 ${state.showPreview ? "w-1/2 min-w-0" : "w-full"}`}>
              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Nombre</label>
                <input
                  value={state.form.name}
                  onChange={(e) => actions.handleFieldChange("name", e.target.value)}
                  placeholder="Ej: Ficha General"
                  className={`w-full rounded-xl border bg-surface-2 px-3 py-2.5 text-sm transition-colors focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/25 ${state.errors.name ? "border-danger/30 focus:border-danger focus:ring-rose-100" : "border-line focus:border-accent"}`}
                />
                {state.errors.name && <p className="mt-1 text-[11px] text-danger">{state.errors.name}</p>}
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Descripción</label>
                <input
                  value={state.form.description}
                  onChange={(e) => actions.handleFieldChange("description", e.target.value)}
                  placeholder="Descripción opcional"
                  className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-sm transition-colors focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Encabezado</label>
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-3 py-2.5 transition-colors hover:border-line">
                  <input
                    type="checkbox"
                    checked={state.form.includeLogo}
                    onChange={actions.toggleIncludeLogo}
                    className="mt-0.5 rounded"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-ink">Incluir logo de la clínica</span>
                    <span className="mt-0.5 block text-[11px] text-ink-3">
                      {clinicLogo
                        ? "El logo aparecerá centrado al inicio del PDF."
                        : "Aún no has subido un logo. Súbelo en Mi Clínica → Editar."}
                    </span>
                  </span>
                </label>
              </div>

              {/* Fields builder */}
              {(!state.selected || !state.hasRecords) && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="text-[11px] font-medium uppercase tracking-wider text-ink-3">Campos</label>
                    <button
                      type="button"
                      onClick={actions.addField}
                      className="rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-line hover:text-ink"
                    >
                      + Agregar campo
                    </button>
                  </div>
                  {state.errors.fields && <p className="mb-2 text-[11px] text-danger">{state.errors.fields}</p>}

                  <div className="space-y-2">
                    {state.form.fields.map((field, idx) => (
                      <div key={idx} className="rounded-xl border border-line bg-surface-2 p-3">
                        <div className="grid grid-cols-[1fr_auto_auto_auto] gap-2 items-center">
                          <input
                            value={field.label}
                            onChange={(e) => actions.updateField(idx, { label: e.target.value })}
                            placeholder="Nombre del campo"
                            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                          />
                          <Select
                            size="sm"
                            wrapperClassName="w-44"
                            value={field.fieldType}
                            ariaLabel="Tipo de campo"
                            onChange={(v) => actions.updateField(idx, { fieldType: v as FieldType })}
                            options={(Object.entries(FIELD_TYPE_LABELS) as [FieldType, string][]).map(([val, lbl]) => ({ value: val, label: lbl }))}
                          />
                          {field.fieldType !== "SIGNATURE" && field.fieldType !== "VARIABLE" && (
                            <label className="flex items-center gap-1 text-xs text-ink-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={field.isRequired}
                                onChange={(e) => actions.updateField(idx, { isRequired: e.target.checked })}
                                className="rounded"
                              />
                              Req.
                            </label>
                          )}
                          {(field.fieldType === "SIGNATURE" || field.fieldType === "VARIABLE") && (
                            <span />
                          )}
                          <div className="flex items-center gap-0.5">
                            <button type="button" onClick={() => actions.moveField(idx, "up")} disabled={idx === 0} className="rounded p-1 text-ink-3 hover:text-ink disabled:opacity-30">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="18 15 12 9 6 15" /></svg>
                            </button>
                            <button type="button" onClick={() => actions.moveField(idx, "down")} disabled={idx === state.form.fields.length - 1} className="rounded p-1 text-ink-3 hover:text-ink disabled:opacity-30">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 12 15 18 9" /></svg>
                            </button>
                            {state.form.fields.length > 1 && (
                              <button type="button" onClick={() => actions.removeField(idx)} className="rounded p-1 text-danger hover:text-danger">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                              </button>
                            )}
                          </div>
                        </div>

                        {field.fieldType === "SELECT" && (
                          <div className="mt-2">
                            <input
                              value={field.options ?? ""}
                              onChange={(e) => actions.updateField(idx, { options: e.target.value })}
                              placeholder="Opciones separadas por coma (ej: Leve, Moderado, Severo)"
                              className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                            />
                          </div>
                        )}

                        {field.fieldType === "VARIABLE" && (
                          <div className="mt-2">
                            <Select
                              size="sm"
                              value={field.options ?? ""}
                              ariaLabel="Variable"
                              placeholder="Seleccionar variable..."
                              onChange={(v) => actions.updateField(idx, { options: v })}
                              options={Object.entries(TEMPLATE_VARIABLES).map(([key, label]) => ({ value: key, label }))}
                            />
                          </div>
                        )}

                        {field.fieldType === "SIGNATURE" && (
                          <div className="mt-2">
                            <Select
                              size="sm"
                              value={field.options ?? "patient"}
                              ariaLabel="Quién firma"
                              onChange={(v) => actions.updateField(idx, { options: v })}
                              options={[{ value: "patient", label: "Firma del Paciente" }, { value: "doctor", label: "Firma del Profesional" }]}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {state.apiError && (
                <div className="animate-fade-in rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
                  {state.apiError}
                </div>
              )}

              <div className="mt-2 flex gap-3">
                <button type="button" onClick={actions.closeModal} className="flex-1 rounded-full border border-line py-2.5 text-sm font-medium text-ink-2 transition-colors hover:border-line hover:text-ink">
                  Cancelar
                </button>
                <button type="submit" disabled={state.isSubmitDisabled} className="flex-1 rounded-full bg-accent py-2.5 text-sm font-semibold text-on-accent transition-all hover:bg-accent hover:shadow-lg hover:shadow-ink/20 disabled:cursor-not-allowed disabled:bg-ink-3 disabled:shadow-none">
                  {state.saving ? "Guardando..." : state.selected ? "Actualizar" : "Guardar"}
                </button>
              </div>
              </form>
              {state.showPreview && (
                <div className="w-1/2 min-w-0">
                  <TemplatePreview
                    templateName={state.form.name || "Nombre de plantilla"}
                    fields={state.form.fields}
                    clinicLogo={clinicLogo}
                    includeLogo={state.form.includeLogo}
                    doctorSignatureUrl={mySignature}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Success Toast */}
      {state.successMessage && (
        <div className="animate-fade-in fixed bottom-6 right-6 z-50 rounded-2xl bg-success px-4 py-3 text-sm font-medium text-white shadow-lg shadow-emerald-500/30">
          {state.successMessage}
        </div>
      )}

      {/* Delete Modal */}
      {state.deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={actions.dismissDeleteModal} />
          <div className="relative w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl shadow-ink/10 animate-modal-in">
            <h3 className="text-lg font-semibold text-ink">Eliminar plantilla</h3>
            <p className="mt-2 text-sm text-ink-2">
              ¿Estás seguro de eliminar la plantilla <span className="font-medium text-ink">{state.deleteTarget.name}</span>?
              {state.deleteTarget._count.clinicalRecords > 0
                ? " Se desactivará porque tiene fichas asociadas."
                : " Esta acción no se puede deshacer."}
            </p>
            {state.deleteError && (
              <div className="mt-4 animate-fade-in rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
                {state.deleteError}
              </div>
            )}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button onClick={actions.dismissDeleteModal} className="rounded-full border border-line px-4 py-2.5 text-sm font-medium text-ink-2 transition-colors hover:border-line hover:text-ink">
                Cancelar
              </button>
              <button onClick={actions.handleDelete} className="rounded-full bg-danger px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-danger hover:shadow-lg hover:shadow-rose-500/20">
                {state.deleteTarget._count.clinicalRecords > 0 ? "Desactivar" : "Eliminar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
