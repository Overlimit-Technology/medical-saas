import { Suspense } from "react";
import EventsScreen from "@/presentation/events/EventsScreen";

export const metadata = { title: "Eventos" };

export default function EventosPage() {
  return (
    <Suspense fallback={null}>
      <EventsScreen />
    </Suspense>
  );
}
