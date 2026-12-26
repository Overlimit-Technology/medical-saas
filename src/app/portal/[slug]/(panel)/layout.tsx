import PortalShell from "@/presentation/portal/PortalShell";
import { PortalService, requirePortalPage } from "@/server/portal/PortalService";

export const dynamic = "force-dynamic";

export default async function PortalPanelLayout(props: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const params = await props.params;

  const {
    children
  } = props;

  const ctx = await requirePortalPage(params.slug);
  const badges = await PortalService.badges(ctx);
  const { patient, clinic } = ctx;

  return (
    <PortalShell
      slug={clinic.slug}
      clinicName={clinic.name}
      clinicPhone={clinic.phone}
      patientName={`${patient.firstName} ${patient.lastName}`}
      initials={`${patient.firstName.charAt(0)}${patient.lastName.charAt(0)}`.toUpperCase()}
      pendingAppointments={badges.pendingAppointments}
      pendingPayments={badges.pendingPayments}
      pendingConsents={badges.pendingConsents}
    >
      {children}
    </PortalShell>
  );
}
