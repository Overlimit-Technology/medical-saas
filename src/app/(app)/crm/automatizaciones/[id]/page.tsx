import { notFound, redirect } from "next/navigation";
import { canRunCampaigns, hasPermission } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import { FlowsService } from "@/server/crm/flows/FlowsService";
import { flowEditorRefs } from "@/server/crm/flows/editorRefs";
import FlowEditor from "@/presentation/crm/automatizaciones/editor/FlowEditor";

export const metadata = { title: "Editor de flujo · CRM · Zensya" };

/** Editor de un flujo a pantalla completa (D-177). Solo administración. */
export default async function FlowEditorPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await requireClinicSession();
  const admin = canRunCampaigns(session);
  if (!admin || !hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");
  const flow = await FlowsService.get(session, params.id).catch(() => null);
  if (!flow) notFound();
  const { refs, emailEnabled } = await flowEditorRefs(session);
  return <FlowEditor flow={flow} refs={refs} emailEnabled={emailEnabled} />;
}
