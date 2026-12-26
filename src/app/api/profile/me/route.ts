import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { cookies } from "next/headers";
import { requireAuthSession, requireClinicSession } from "@/server/auth/requireSession";
import { createSessionCookieValue } from "@/lib/session";
import { resolveSingleClinicLabel } from "@/server/clinics/clinicDisplay";

export const dynamic = "force-dynamic";

const profileUpdateSchema = z.object({
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  phone: z.string().trim().optional().nullable(),
  image: z.string().trim().url().optional().nullable().or(z.literal("")),
  teamCategoryId: z.string().optional().nullable(),
});

function mapProfile(item: {
  id: string;
  email: string;
  role: string;
  isSuperAdmin: boolean;
  permissions: string[];
  image: string | null;
  profile: {
    firstName: string;
    lastName: string;
    phone: string | null;
    signatureUrl: string | null;
    teamCategoryId: string | null;
    teamCategory: { id: string; name: string } | null;
  } | null;
}) {
  return {
    id: item.id,
    email: item.email,
    role: item.role,
    isSuperAdmin: item.isSuperAdmin,
    permissions: item.permissions,
    image: item.image,
    firstName: item.profile?.firstName ?? "",
    lastName: item.profile?.lastName ?? "",
    phone: item.profile?.phone ?? "",
    signatureUrl: item.profile?.signatureUrl ?? null,
    teamCategoryId: item.profile?.teamCategoryId ?? null,
    teamCategoryName: item.profile?.teamCategory?.name ?? null,
  };
}

export async function GET() {
  try {
    const session = await requireClinicSession();
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        id: true,
        email: true,
        role: true,
        isSuperAdmin: true,
        permissions: true,
        image: true,
        accessProfile: { select: { id: true, clinicId: true, name: true, homeVariant: true, hiddenModules: true, menuLayout: true } },
        clinicMemberships: { where: { clinicId: session.clinicId }, select: { menuLayout: true }, take: 1 },
        profile: {
          select: {
            firstName: true,
            lastName: true,
            phone: true,
            signatureUrl: true,
            teamCategoryId: true,
            teamCategory: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!user) {
      return NextResponse.json({ ok: false, error: "Usuario no encontrado." }, { status: 404 });
    }

    // Sesión 8: si el rol o los permisos cambiaron (por ejemplo, al cambiar su perfil), se renueva la
    // cookie para que el middleware use los nuevos sin tener que volver a entrar. Se conserva el vencimiento.
    const raw = await requireAuthSession();
    const same = raw.role === user.role && JSON.stringify([...(raw.permissions ?? [])].sort()) === JSON.stringify([...user.permissions].sort());
    if (!same && process.env.SESSION_SECRET) {
      const value = createSessionCookieValue({ ...raw, role: user.role, permissions: user.permissions, isSuperAdmin: user.isSuperAdmin }, process.env.SESSION_SECRET);
      (await cookies()).set("mg_session", value, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: new Date(raw.exp * 1000) });
    }

    const clinicLabel = await resolveSingleClinicLabel(session.clinicId);
    // El perfil (cargo) solo se aplica en la sede donde se creó.
    const access = user.accessProfile && user.accessProfile.clinicId === session.clinicId ? user.accessProfile : null;
    return NextResponse.json({
      ok: true,
      item: {
        ...mapProfile(user),
        accessProfile: access ? { id: access.id, name: access.name, homeVariant: access.homeVariant, hiddenModules: access.hiddenModules, menuLayout: access.menuLayout } : null,
        // Menú lateral propio en esta sede (null = el inicial de su cargo).
        menuLayout: user.clinicMemberships[0]?.menuLayout ?? null,
      },
      clinicLabel,
    });
  } catch (error) {
    return apiError(error, "No se pudo cargar el perfil.");
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    const body = await req.json();
    const parsed = profileUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    }

    const image = parsed.data.image ? parsed.data.image.trim() : null;
    const phone = parsed.data.phone ? parsed.data.phone.trim() : null;
    const teamCategoryId = parsed.data.teamCategoryId || null;

    const user = await prisma.user.update({
      where: { id: session.userId },
      data: {
        image,
        profile: {
          upsert: {
            create: {
              firstName: parsed.data.firstName,
              lastName: parsed.data.lastName,
              phone,
              teamCategoryId,
            },
            update: {
              firstName: parsed.data.firstName,
              lastName: parsed.data.lastName,
              phone,
              teamCategoryId,
            },
          },
        },
      },
      select: {
        id: true,
        email: true,
        role: true,
        isSuperAdmin: true,
        permissions: true,
        image: true,
        profile: {
          select: {
            firstName: true,
            lastName: true,
            phone: true,
            signatureUrl: true,
            teamCategoryId: true,
            teamCategory: { select: { id: true, name: true } },
          },
        },
      },
    });

    const clinicLabel = await resolveSingleClinicLabel(session.clinicId);
    return NextResponse.json({
      ok: true,
      item: mapProfile(user),
      clinicLabel,
    });
  } catch (error) {
    return apiError(error, "No se pudo actualizar el perfil.");
  }
}
