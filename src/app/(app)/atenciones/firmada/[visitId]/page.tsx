import ClinicalLock from "@/presentation/clinical/ClinicalLock";
import SignedVisit from "@/presentation/clinical/SignedVisit";

/** Una atención firmada. El enlace sirve con el id de la atención o con el de su cita. */
export default async function SignedVisitPage(props: { params: Promise<{ visitId: string }> }) {
  const params = await props.params;
  return (
    <ClinicalLock>
      <SignedVisit id={params.visitId} />
    </ClinicalLock>
  );
}
