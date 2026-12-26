import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { ProfessionalInvoicesService } from "@/server/professional-payouts/ProfessionalInvoicesService";

export const dynamic = "force-dynamic";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("issue"), invoiceNumber: z.string().trim().min(1).max(10) }),
  z.object({
    action: z.literal("status"),
    status: z.enum(["PAID", "CANCELLED", "PENDING"]),
  }),
]);

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    const parsed = bodySchema.safeParse(await req.json());

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." },
        { status: 400 }
      );
    }

    if (parsed.data.action === "issue") {
      await ProfessionalInvoicesService.markIssued({
        clinicId: session.clinicId,
        id: params.id,
        actorUserId: session.userId,
        canManage: session.role === "ADMIN" || session.isSuperAdmin,
        canIssueDelegated: session.permissions.includes("LIQUIDACIONES"),
        invoiceNumber: parsed.data.invoiceNumber,
      });
    } else {
      if (session.role !== "ADMIN" && !session.isSuperAdmin && !session.permissions.includes("LIQUIDACIONES")) {
        return NextResponse.json(
          { ok: false, error: "Solo un administrador puede cambiar este estado." },
          { status: 403 }
        );
      }
      await ProfessionalInvoicesService.setStatus({
        clinicId: session.clinicId,
        id: params.id,
        status: parsed.data.status,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo actualizar la boleta.");
  }
}
