import PortalRecover from "@/presentation/portal/PortalRecover";

export default async function PortalRecuperar(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  return <PortalRecover slug={params.slug} />;
}
