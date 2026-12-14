import { Suspense } from "react";
import ApiSettings from "@/presentation/settings/ApiSettings";

export const metadata = { title: "API y webhooks" };

export default function ApiSettingsPage() {
  return (
    <Suspense fallback={null}>
      <ApiSettings />
    </Suspense>
  );
}
