import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { eventErrorResponse } from "@/server/events/http";
import { AuditService } from "@/server/audit/AuditService";
import { leadFormsForClinic, saveLeadForm } from "@/server/crm/leadAds/LeadAdsService";
import { flowEditorRefs } from "@/server/crm/flows/editorRefs";
import { FIELD_TARGET_LABEL, type FieldTarget } from "@/lib/crm/leadAds";

export const dynamic = "force-dynamic";

/** 2.7 · Formularios de Lead Ads de la página conectada, con su embudo, etapa, responsable y mapeo. Solo ADMIN. */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const [data, { refs }] = await Promise.all([leadFormsForClinic(session.clinicId), flowEditorRefs(session)]);
    return NextResponse.json({ ok: true, ...data, columns: refs.columns, members: refs.members });
  } catch (error) {
    return eventErrorResponse(error, "No se pudieron cargar los formularios de Meta.");
  }
}

const targets = Object.keys(FIELD_TARGET_LABEL) as [FieldTarget, ...FieldTarget[]];
const bodySchema = z.object({
  formId: z.string().regex(/^\d{1,32}$/),
  pageId: z.string().regex(/^\d{1,32}$/),
  name: z.string().trim().max(120),
  columnId: z.string().max(60).nullable(),
  ownerUserId: z.string().max(60).nullable(),
  fieldMap: z.record(z.string().max(120), z.enum(targets)).default({}),
  active: z.boolean().default(true),
});

export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const item = await saveLeadForm(session.clinicId, parsed.data);
    await AuditService.record(
      {
        clinicId: session.clinicId,
        actorId: session.userId,
        module: "configuracion",
        action: "crm_lead_ads_form",
        summary: `Configuró el formulario de Lead Ads «${item.name || item.formId}»`,
        entityType: "meta_lead_form",
        entityId: item.id,
        detail: JSON.stringify({ formId: item.formId, columnId: item.columnId, ownerUserId: item.ownerUserId, active: item.active }),
      },
      req
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof Error && /no encontrad/.test(error.message)) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
    return eventErrorResponse(error, "No se pudo guardar el formulario.");
  }
}
