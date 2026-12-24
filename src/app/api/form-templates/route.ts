import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { FormTemplatesService } from "@/server/form-templates/FormTemplatesService";
import type { TemplateType } from "@prisma/client";

const fieldSchema = z.object({
  label: z.string().trim().min(1),
  fieldType: z.enum(["TEXT", "NUMBER", "DATE", "SELECT", "TEXTAREA", "BOOLEAN", "SIGNATURE", "VARIABLE"]),
  position: z.number().int().min(0),
  isRequired: z.boolean().default(false),
  options: z.string().nullable().optional(),
  defaultValue: z.string().nullable().optional(),
});

const createSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().nullable().optional(),
  includeLogo: z.boolean().default(true),
  templateType: z.enum(["REPORT", "CONSENT", "ATTENDANCE_CERTIFICATE", "ORDER", "BUDGET", "PRESCRIPTION", "GENERIC"]).default("REPORT"),
  // PA07: texto del documento (HTML del editor con {{datos}}). Los tipos de texto no necesitan campos.
  body: z.string().max(200_000).nullable().optional(),
  fields: z.array(fieldSchema).default([]),
  replaces: z.string().max(60).nullable().optional(),
});

export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN", "DOCTOR"]);

    const { searchParams } = new URL(req.url);
    const typeParam = searchParams.get("type") as TemplateType | null;

    const items = await FormTemplatesService.list(
      session.clinicId,
      { userId: session.userId, role: session.role },
      typeParam ?? undefined,
    );
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return apiError(error, "Error al cargar plantillas.");
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN", "DOCTOR"]);

    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Revisa el nombre y las preguntas." }, { status: 400 });
    }

    const item = await FormTemplatesService.create(
      session.clinicId,
      { userId: session.userId, role: session.role },
      parsed.data,
    );
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al crear plantilla.";
    const status = message.includes("existe") || message.includes("Unique") ? 409 : message.includes("Solo los") || message.includes("No puedes") ? 403 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
