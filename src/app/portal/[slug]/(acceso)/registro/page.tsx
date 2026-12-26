import PortalSignup from "@/presentation/portal/PortalSignup";

export default async function PortalRegistro(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  return <PortalSignup slug={params.slug} />;
}
