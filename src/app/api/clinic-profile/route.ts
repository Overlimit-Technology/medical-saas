import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { prisma } from "@/lib/prisma";

const patchSchema = z.object({
  name: z.string().min(1).optional(),
  city: z.string().optional(),
  address: z.string().optional(),
  phone: z.string().optional(),
  legalName: z.string().trim().max(160).optional(),
  taxId: z.string().trim().max(20).optional(),
  email: z.union([z.literal(""), z.string().trim().email("El correo no es valido.").max(160)]).optional(),
  websiteUrl: z
    .string()
    .trim()
    .max(200)
    .refine((v) => v === "" || /^https?:\/\//.test(v), { message: "El sitio web debe empezar con https://" })
    .optional(),
  brandColor: z
    .string()
    .trim()
    .refine((v) => v === "" || /^#[0-9a-fA-F]{6}$/.test(v), { message: "El color debe tener el formato #RRGGBB." })
    .optional(),
  logoUrl: z
    .string()
    .refine((v) => v === "" || /^https?:\/\//.test(v), {
      message: "El logo debe ser una URL valida.",
    })
    .nullable()
    .optional(),
});

export async function GET() {
  try {
    const session = await requireClinicSession();

    const clinic = await prisma.clinic.findUnique({
      where: { id: session.clinicId },
      select: {
        name: true,
        city: true,
        address: true,
        phone: true,
        legalName: true,
        taxId: true,
        logo: true,
        email: true,
        settings: { select: { logoBase64: true, brandColor: true, websiteUrl: true } },
      },
    });

    return NextResponse.json({
      ok: true,
      name: clinic?.name ?? "",
      city: clinic?.city ?? "",
      address: clinic?.address ?? "",
      phone: clinic?.phone ?? "",
      legalName: clinic?.legalName ?? "",
      taxId: clinic?.taxId ?? "",
      email: clinic?.email ?? "",
      websiteUrl: clinic?.settings?.websiteUrl ?? "",
      brandColor: clinic?.settings?.brandColor ?? null,
      // `logo` es la URL de Cloudinary; `logoBase64` es el formato antiguo (fallback).
      logoUrl: clinic?.logo ?? clinic?.settings?.logoBase64 ?? null,
      isAdmin: session.role === "ADMIN",
    });
  } catch (error) {
    return apiError(error, "Error al cargar perfil.");
  }
}

export async function PATCH(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);

    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." },
        { status: 400 }
      );
    }

    const { name, city, address, phone, legalName, taxId, logoUrl, email, websiteUrl, brandColor } = parsed.data;

    const clinicUpdate: Record<string, unknown> = {};
    if (name !== undefined) clinicUpdate.name = name;
    if (city !== undefined) clinicUpdate.city = city;
    if (address !== undefined) clinicUpdate.address = address;
    if (phone !== undefined) clinicUpdate.phone = phone;
    if (legalName !== undefined) clinicUpdate.legalName = legalName || null;
    if (taxId !== undefined) clinicUpdate.taxId = taxId || null;
    if (email !== undefined) clinicUpdate.email = email || null;
    if (logoUrl !== undefined) clinicUpdate.logo = logoUrl || null;

    if (Object.keys(clinicUpdate).length > 0) {
      await prisma.clinic.update({
        where: { id: session.clinicId },
        data: clinicUpdate,
      });
    }

    // Color de marca y sitio web viven en ClinicSettings (se crea la fila si la sede aun no la tiene).
    const settingsUpdate: Record<string, string | null> = {};
    if (brandColor !== undefined) settingsUpdate.brandColor = brandColor ? brandColor.toLowerCase() : null;
    if (websiteUrl !== undefined) settingsUpdate.websiteUrl = websiteUrl || null;
    if (Object.keys(settingsUpdate).length > 0) {
      await prisma.clinicSettings.upsert({
        where: { clinicId: session.clinicId },
        update: settingsUpdate,
        create: { clinicId: session.clinicId, ...settingsUpdate },
      });
    }

    // Al fijar una URL nueva se descarta el base64 heredado para no dejar dos fuentes.
    if (logoUrl !== undefined) {
      await prisma.clinicSettings.updateMany({
        where: { clinicId: session.clinicId },
        data: { logoBase64: null },
      });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "Error al guardar perfil.");
  }
}
