"use client";

import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { Button, SkeletonRows, useToast } from "@/presentation/ui";
import ClinicalHistoryPanel from "@/presentation/clinical-history/ClinicalHistoryPanel";
import { useClinicalRecordsViewModel } from "@/presentation/clinical-records/ClinicalRecordsViewModel";
import ClinicalRecordsList from "@/presentation/clinical-records/ClinicalRecordsList";
import ClinicalRecordForm from "@/presentation/clinical-records/ClinicalRecordForm";
import TemplateSelector from "@/presentation/clinical-records/TemplateSelector";
import SignedVisits from "./SignedVisits";

/**
 * Fichas clínicas del paciente. Solo se muestra a quien puede ver datos clínicos (canSeeClinical);
 * la API registra cada lectura en AuditLog. Los formularios internos se rediseñan en la sesión 6.
 */
export default function HistoriaClinica({ patientId, patientName }: { patientId: string; patientName: string }) {
  const toast = useToast();
  const { state, actions } = useClinicalRecordsViewModel(patientId);
  const [historyOpen, setHistoryOpen] = useState(false);

  useEffect(() => {
    if (state.successMessage) toast({ tone: "success", message: state.successMessage });
  }, [state.successMessage, toast]);

  if (state.loading) return <SkeletonRows rows={3} label="Cargando fichas" />;

  if (state.isFormOpen && state.selectedTemplate) {
    return (
      <ClinicalRecordForm
        templateName={state.selectedTemplate.name}
        fields={state.selectedTemplate.fields}
        values={state.values}
        saving={state.saving}
        apiError={state.apiError}
        isEdit={Boolean(state.editingRecord)}
        patientName={patientName}
        doctorName=""
        clinicLogo={state.clinicLogo}
        includeLogo={state.selectedTemplate.includeLogo !== false}
        doctorSignatureUrl={state.doctorSignatureUrl}
        onFieldChange={actions.setFieldValue}
        onSubmit={actions.handleSubmit}
        onCancel={actions.closeForm}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" icon={History} onClick={() => setHistoryOpen(true)}>Historial de cambios</Button>
      </div>
      <ClinicalHistoryPanel patientId={patientId} open={historyOpen} onClose={() => setHistoryOpen(false)} />
      <SignedVisits patientId={patientId} />
      <TemplateSelector templates={state.templates} onSelect={actions.openCreateForm} />
      <ClinicalRecordsList records={state.records} patientName={patientName} clinicLogo={state.clinicLogo} error={state.loadError} onRetry={actions.reload} onEdit={actions.openEditForm} />
    </div>
  );
}
