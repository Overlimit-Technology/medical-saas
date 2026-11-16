import type { Metadata } from "next";
import Portal from "@/presentation/portal/PortalLink";

export const metadata: Metadata = { title: "Mi portal", robots: { index: false, follow: false } };

export default function PortalPage({ params }: { params: { token: string } }) {
  return <Portal token={params.token} />;
}
