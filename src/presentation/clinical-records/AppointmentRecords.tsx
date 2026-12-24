"use client";

import { useClinicalRecordsViewModel } from "@/presentation/clinical-records/ClinicalRecordsViewModel";
import ClinicalRecordsList from "@/presentation/clinical-records/ClinicalRecordsList";
import ClinicalRecordForm from "@/presentation/clinical-records/ClinicalRecordForm";
import TemplateSelector from "@/presentation/clinical-records/TemplateSelector";

/**
 * 1.5 · Fichas clínicas de una cita (antes en /appointments/[id]). Se muestran en el panel de la cita de la Agenda
 * y, para quien no tiene Agenda, en la pestaña de historia clínica de la ficha del paciente, filtrada por la cita.
 */
export default function AppointmentRecords({
  appointmentId,
  patientId,
  patientName,
  doctorName,
  title = "Fichas clínicas de esta cita",
  onBack,
}: {
  appointmentId: string;
  patientId: string;
  patientName: string;
  doctorName: string;
  title?: string;
  /** Si viene, muestra «Volver» (por ejemplo, para regresar a las acciones del panel de la cita). */
  onBack?: () => void;
}) {
  const { state, actions } = useClinicalRecordsViewModel(patientId, appointmentId);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        {onBack ? (
          <button type="button" onClick={onBack} className="text-sm font-medium text-accent-strong hover:underline">
            Volver
          </button>
        ) : null}
      </div>

      {state.loading && <p className="text-sm text-ink-3">Cargando fichas...</p>}

      {!state.loading && !state.isFormOpen && (
        <>
          <TemplateSelector
            templates={state.templates}
            onSelect={actions.openCreateForm}
          />
          <ClinicalRecordsList
            records={state.records}
            patientName={patientName}
            clinicLogo={state.clinicLogo}
            error={state.loadError}
            onRetry={actions.reload}
            onEdit={actions.openEditForm}
          />
        </>
      )}

      {state.isFormOpen && state.selectedTemplate && (
        <ClinicalRecordForm
          templateName={state.selectedTemplate.name}
          fields={state.selectedTemplate.fields}
          values={state.values}
          saving={state.saving}
          apiError={state.apiError}
          isEdit={Boolean(state.editingRecord)}
          patientName={patientName}
          doctorName={doctorName}
          clinicLogo={state.clinicLogo}
          includeLogo={state.selectedTemplate.includeLogo !== false}
          doctorSignatureUrl={state.doctorSignatureUrl}
          onFieldChange={actions.setFieldValue}
          onSubmit={actions.handleSubmit}
          onCancel={actions.closeForm}
        />
      )}

      {state.successMessage && (
        <div className="animate-fade-in fixed bottom-6 right-6 z-50 rounded-2xl bg-success px-4 py-3 text-sm font-medium text-white shadow-lg shadow-emerald-500/30">
          {state.successMessage}
        </div>
      )}
    </div>
  );
}

