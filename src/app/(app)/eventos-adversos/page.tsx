import { Suspense } from "react";
import AdverseEventsScreen from "@/presentation/quality/AdverseEventsScreen";

export const metadata = { title: "Registro de incidentes" };

export default function EventosAdversosPage() {
  return (
    <Suspense fallback={null}>
      <AdverseEventsScreen />
    </Suspense>
  );
}
