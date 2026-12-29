import { NextResponse } from "next/server";
import { assertCanAddMember } from "@/server/plans/EntitlementsService";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { uniqueFields } from "@/lib/uniqueFields";
import { weekOf } from "@/lib/clinic/hours";
import { readOwnHours } from "@/lib/clinic/ownHours";
import { generatePassword, hashPassword } from "@/lib/password";
import { normalizeId } from "@/lib/normalize";
import { ClinicsService } from "@/server/clinics/ClinicsService";
import { resolveClinicLabels } from "@/server/clinics/clinicDisplay";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { DoctorsService } from "@/server/doctors/DoctorsService";
import { sendEmail } from "@/server/notifications/email";
import { resolveEmailTemplate } from "@/server/notifications/emailTemplates";
import { normalizePermissions } from "@/lib/permissions";
import { AuditService } from "@/server/audit/AuditService";
import { TeamService } from "@/server/team/TeamService";

const userCreateSchema = z.object({
  email: z.string().email(),
  role: z.enum(["ADMIN", "DOCTOR", "SECRETARY"]),
  isSuperAdmin: z.boolean().optional(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  rut: z.string().min(1),
  specialty: z.string().optional().nullable(),
  professionId: z.string().min(1).optional().nullable(),
  professionName: z.string().trim().max(60).optional().nullable(),
  permissions: z.array(z.string()).optional(),
  clinicId: z.string().optional(),
  clinicIds: z.array(z.string().min(1)).optional(),
});

async function ensureRutAvailable(rut: string) {
  const normalized = normalizeId(rut);

  const existingDoctor = await prisma.doctorProfile.findFirst({
    where: { rutNormalized: normalized },
    select: { id: true },
  });
  if (existingDoctor) {
    throw new Error("Ese RUT ya está registrado en otra persona.");
  }

  const profiles = await prisma.userProfile.findMany({
    where: { rut: { not: null } },
    select: { rut: true },
  });
  const existsInProfiles = profiles.some(
    (profile) => normalizeId(profile.rut ?? "") === normalized
  );
  if (existsInProfiles) {
    throw new Error("Ese RUT ya está registrado en otra persona.");
  }
}

function getUserCreationErrorMessage(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    const target = uniqueFields(error).join(", ").toLowerCase();

    if (target.includes("email")) {
      return "Ya existe una persona con ese correo.";
    }
    if (target.includes("rut")) {
      return "Ese RUT ya está registrado en otra persona.";
    }

    return "Ya existe una persona con esos datos.";
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "No se pudo crear el usuario.";
}

async function sendWelcomeEmail(
  origin: string,
  clinicId: string,
  payload: { to: string; name: string; email: string; password: string; clinicLabels: string[] }
) {
  const clinics =
    payload.clinicLabels.length > 1
      ? payload.clinicLabels.join(", ")
      : payload.clinicLabels[0] ?? "Sede no especificada";

  const tpl = await resolveEmailTemplate(clinicId, "USER_WELCOME", {
    name: payload.name,
    email: payload.email,
    password: payload.password,
    clinics,
  }, { cta: { url: `${origin}/login`, label: "Iniciar sesión" } });

  if (!tpl.enabled) return;

  const sent = await sendEmail({
    origin,
    to: payload.to,
    subject: tpl.subject,
    html: tpl.body,
  });

  if (!sent.ok) {
    throw new Error(sent.error);
  }
}

export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "USERS");

    const items = await prisma.user.findMany({
      where: {
        role: { in: ["ADMIN", "DOCTOR", "SECRETARY"] },
        status: "ACTIVE",
        clinicMemberships: {
          some: { clinicId: session.clinicId, status: "ACTIVE" },
        },
      },
      include: {
        profile: true,
        doctorProfile: { include: { profession: { select: { id: true, name: true } } } },
        clinicMemberships: { where: { clinicId: session.clinicId }, select: { weeklyHours: true, visitMinutes: true, videoLink: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    const clinic = await prisma.clinic.findUnique({
      where: { id: session.clinicId },
      select: { weeklyHours: true, openingTime: true, closingTime: true, settings: { select: { bookingSlotMinutes: true } } },
    });

    // QA sesión 10 (mínimo acceso): RUN, teléfono y firma del personal solo para el Administrador.
    const admin = session.role === "ADMIN" || session.isSuperAdmin === true;
    const people = items.map(({ clinicMemberships: [here], ...u }) => ({ ...u, weeklyHours: readOwnHours(here?.weeklyHours), visitMinutes: here?.visitMinutes ?? null, videoLink: here?.videoLink ?? null }));
    const visible = admin
      ? people
      : people.map((u) => ({
          ...u,
          videoLink: null,
          profile: u.profile ? { ...u.profile, rut: null, phone: null, signatureUrl: null } : null,
          doctorProfile: u.doctorProfile ? { ...u.doctorProfile, rut: null, rutNormalized: null } : null,
        }));

    return NextResponse.json({ ok: true, items: visible, clinic: { week: weekOf(clinic), minutes: clinic?.settings?.bookingSlotMinutes ?? 30 } });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los usuarios.");
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "USERS");

    const body = await req.json();
    const parsed = userCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Los datos del usuario no son válidos." }, { status: 400 });
    }
    if (parsed.data.isSuperAdmin && parsed.data.role !== "ADMIN") {
      return NextResponse.json(
        { ok: false, error: "Solo los usuarios admin pueden ser super admin." },
        { status: 400 }
      );
    }

    // Anti-escalacion: solo un ADMIN crea administradores y solo un super admin crea super admins.
    if (parsed.data.role === "ADMIN" && session.role !== "ADMIN") {
      return NextResponse.json(
        { ok: false, error: "Solo un administrador puede crear otros administradores." },
        { status: 403 }
      );
    }
    if (parsed.data.isSuperAdmin === true && session.isSuperAdmin !== true) {
      return NextResponse.json(
        { ok: false, error: "Solo un super admin puede crear otro super admin." },
        { status: 403 }
      );
    }

    const selectedClinics = parsed.data.clinicIds?.length
      ? parsed.data.clinicIds
      : parsed.data.clinicId
        ? [parsed.data.clinicId]
        : [session.clinicId];
    const clinicIds = Array.from(new Set(selectedClinics));
    await Promise.all(
      clinicIds.map((clinicId) => ClinicsService.selectActiveClinic(session.userId, clinicId))
    );
    const clinicLabels = await resolveClinicLabels(clinicIds);
    const former = await TeamService.formerWith(session.clinicId, parsed.data);
    if (former) {
      return NextResponse.json(
        { ok: false, error: `${former} ya estuvo en el equipo. Al final de esta página, en «Ya no están en el equipo», toca «Volver a darle acceso».` },
        { status: 409 }
      );
    }
    await ensureRutAvailable(parsed.data.rut);
    // PS03: tope de profesionales (Esencial 5, Consulta 20) y de usuarios de apoyo (Esencial 1, Consulta 3) en cada sede elegida.
    await assertCanAddMember(clinicIds, parsed.data.role);
    const requestedPermissions = normalizePermissions(parsed.data.permissions);
    // Dar permisos es tarea del Administrador (decisiones.md D-28). Quien crea con USERS sin ser
    // Administrador deja a la persona sin permisos; el Administrador se los asigna después.
    const permissions = session.role === "ADMIN" ? requestedPermissions : [];

    const generatedPassword = generatePassword();
    let item: { id: string; email: string };

    if (parsed.data.role === "DOCTOR") {
      item = await DoctorsService.create({
        email: parsed.data.email,
        password: generatedPassword,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        phone: null,
        rut: parsed.data.rut,
        specialty: parsed.data.specialty ?? null,
        professionId: parsed.data.professionId ?? null,
        professionName: parsed.data.professionName ?? null,
        permissions,
        clinicIds,
      });
    } else {
      const passwordHash = await hashPassword(generatedPassword);
      item = await prisma.user.create({
        data: {
          email: parsed.data.email,
          passwordHash,
          mustChangePassword: true,
          role: parsed.data.role,
          isSuperAdmin:
            parsed.data.role === "ADMIN" && parsed.data.isSuperAdmin === true && session.isSuperAdmin === true,
          permissions,
          status: "ACTIVE",
          profile: {
            create: {
              firstName: parsed.data.firstName,
              lastName: parsed.data.lastName,
              phone: null,
              rut: parsed.data.rut,
            },
          },
          clinicMemberships: {
            create: clinicIds.map((clinicId) => ({ clinicId, status: "ACTIVE" })),
          },
        },
        select: { id: true, email: true },
      });
    }

    try {
      const origin = new URL(req.url).origin;
      await sendWelcomeEmail(origin, session.clinicId, {
        to: parsed.data.email,
        name: parsed.data.firstName,
        email: parsed.data.email,
        password: generatedPassword,
        clinicLabels,
      });
    } catch (error) {
      await prisma.user.delete({ where: { id: item.id } }).catch(() => null);
      console.error("[users] correo de bienvenida:", error);
      // QA sesión 10: decir qué pasó y qué hacer (la clave temporal solo viaja por correo).
      throw new Error(
        `No agregamos a ${parsed.data.firstName}: no pudimos enviarle el correo con su clave. Revisa que esté bien escrito y vuelve a intentarlo. Si sigue fallando, escríbenos a hola@zensya.cl.`
      );
    }

    await AuditService.record(
      { clinicId: session.clinicId, actorId: session.userId, module: "usuarios", action: "user_added", entityType: "User", entityId: item.id, security: true, summary: `Agregó al equipo a ${parsed.data.firstName} ${parsed.data.lastName}` },
      req
    );
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    const message = getUserCreationErrorMessage(error);
    const normalizedMessage = message.toLowerCase();
    const status =
      normalizedMessage.includes("registrado") || normalizedMessage.includes("ya existe") ? 409 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
