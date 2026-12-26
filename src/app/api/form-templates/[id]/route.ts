import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { FormTemplatesService } from "@/server/form-templates/FormTemplatesService";

const fieldSchema = z.object({
  label: z.string().trim().min(1),
  fieldType: z.enum(["TEXT", "NUMBER", "DATE", "SELECT", "TEXTAREA", "BOOLEAN", "SIGNATURE", "VARIABLE"]),
  position: z.number().int().min(0),
  isRequired: z.boolean().default(false),
  options: z.string().nullable().optional(),
  defaultValue: z.string().nullable().optional(),
});

const updateSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().nullable().optional(),
  includeLogo: z.boolean().optional(),
  isActive: z.boolean().optional(),
  fields: z.array(fieldSchema).optional(),
  body: z.string().max(200_000).nullable().optional(),
});

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN", "DOCTOR"]);

    const item = await FormTemplatesService.getById(params.id, session.clinicId);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al cargar plantilla.";
    const status = message.includes("no encontrada") ? 404 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}

export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN", "DOCTOR"]);

    const body = await req.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Revisa el nombre y las preguntas." }, { status: 400 });
    }

    const item = await FormTemplatesService.update(params.id, session.clinicId, { userId: session.userId, role: session.role }, parsed.data);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al actualizar plantilla.";
    const status = message.includes("no encontrada") ? 404 : message.includes("existe") ? 409 : message.includes("No puedes") ? 403 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN", "DOCTOR"]);

    await FormTemplatesService.remove(params.id, session.clinicId, { userId: session.userId, role: session.role });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al eliminar plantilla.";
    const status = message.includes("no encontrada") ? 404 : message.includes("No puedes") ? 403 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
