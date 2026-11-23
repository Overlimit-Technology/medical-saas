import ClinicalLock from "@/presentation/clinical/ClinicalLock";
import PatientClinicalSummary from "@/presentation/patients/summary/PatientClinicalSummary";

export default function PatientSummaryPage({ params }: { params: { id: string } }) {
  return (
    <ClinicalLock>
      <PatientClinicalSummary patientId={params.id} />
    </ClinicalLock>
  );
}
