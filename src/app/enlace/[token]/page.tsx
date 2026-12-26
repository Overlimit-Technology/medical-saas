import type { Metadata } from "next";
import Portal from "@/presentation/portal/PortalLink";

export const metadata: Metadata = { title: "Mi portal", robots: { index: false, follow: false } };

export default async function PortalPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  return <Portal token={params.token} />;
}
