/**
 * Base de la demo: clínicas con su plan y ajustes, cuentas del equipo con sus cargos, boxes, recursos, prestaciones y
 * cajas. Se crea siempre desde cero (el script borra antes lo que haya de la demo).
 */
import { prisma } from "@/lib/prisma";
import { proposeFromTemplate } from "@/lib/profiles";
import { hashPassword } from "@/lib/password";
import { PerfilesService } from "@/server/perfiles/PerfilesService";
import { CLINICS, STAFF, TREATMENTS, type ClinicKey } from "./config";
import { dayOffset, at, formatRut, normalizeRut, log } from "./lib";

export type Ctx = {
  passwordHash: string;
  clinics: Record<ClinicKey, string>;
  /** Box principal de cada profesional por sede. */
  doctorBox: Record<string, Partial<Record<ClinicKey, string>>>;
  boxes: Record<ClinicKey, Record<string, string>>;
  /** clave de prestación → id, por sede. */
  treatments: Record<ClinicKey, Record<string, { id: string; name: string; price: number }>>;
  registers: Record<ClinicKey, string>;
  ownerId: string;
  adminBasicaId: string;
  recepcionId: string;
};

const DOCTOR_PERMISSIONS = ["AGENDA", "CLINICAL_VISITS", "PATIENTS", "CHAT", "TAREAS", "SEGUIMIENTO"];

const BOXES: Record<ClinicKey, string[]> = {
  centro: ["Box 1", "Box 2", "Box 3", "Box Dental", "Sala Kine", "Box Estética", "Box Psicología"],
  vina: ["Box 1", "Box 2"],
  basica: ["Box 1", "Box 2"],
};
const DOCTOR_BOX: Record<string, Partial<Record<ClinicKey, string>>> = {
  demo_u_medicina: { centro: "Box 1", vina: "Box 1" },
  demo_u_nutricion: { centro: "Box 2" },
  demo_u_odontologia: { centro: "Box Dental" },
  demo_u_kinesiologia: { centro: "Sala Kine" },
  demo_u_dermatologia: { centro: "Box Estética" },
  demo_u_psicologia: { centro: "Box Psicología" },
  demo_u_medicina_basica: { basica: "Box 1" },
};

/** Hash de la contraseña común de las cuentas de prueba (@test.cl). Se copia tal cual: no se conoce ni se imprime. */
async function commonPasswordHash() {
  const rows = await prisma.user.findMany({
    where: { email: { endsWith: "@test.cl" }, passwordHash: { not: null } },
    select: { passwordHash: true },
  });
  const counts = new Map<string, number>();
  for (const r of rows) if (r.passwordHash) counts.set(r.passwordHash, (counts.get(r.passwordHash) ?? 0) + 1);
  const [best] = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  if (best && best[1] >= 3) return best[0];
  // En desarrollo puede no haber cuentas @test.cl: se usa una clave de prueba solo local.
  if (process.env.DEMO_TARGET === "dev") return hashPassword("demo-local-2026");
  throw new Error("No encontré la contraseña común de las cuentas @test.cl.");
}

export async function seedBase(): Promise<Ctx> {
  const passwordHash = await commonPasswordHash();
  log("Base", "clínicas");

  const clinics = {} as Ctx["clinics"];
  for (const [key, c] of Object.entries(CLINICS) as [ClinicKey, (typeof CLINICS)[ClinicKey]][]) {
    const basic = c.plan === "basic";
    await prisma.clinic.create({
      data: {
        id: c.id,
        name: c.name,
        city: c.city,
        regionCode: c.regionCode,
        address: c.address,
        phone: c.phone,
        email: `contacto.${key}@demo.zensya.cl`,
        legalName: basic ? "Clínica Demo Básica SpA" : "Centro Médico Demo Zensya SpA",
        taxId: basic ? "77.654.321-0" : "76.123.456-0",
        openingTime: "08:00",
        closingTime: "20:00",
        billingStatus: basic ? "TRIAL" : "ACTIVE",
        planName: basic ? "Basic" : "Enterprise",
        trialEndsAt: basic ? at(dayOffset(18), "23:59") : null,
        subscriptionStartedAt: basic ? null : at(dayOffset(-120), "09:00"),
        clinicType: basic ? "medicina" : "policlinico",
        onboardingCompletedAt: at(dayOffset(basic ? -12 : -120), "10:00"),
        createdAt: at(dayOffset(basic ? -12 : -120), "09:00"),
        settings: {
          create: {
            portalSlug: c.portalSlug,
            portalEnabled: true,
            bookingKey: c.bookingKey,
            bookingEnabled: true,
            reviewGateKey: c.reviewGateKey,
            requestKey: c.requestKey,
            clinicalAiEnabled: !basic,
            // Las encuestas de la demo se crean ya respondidas: el envío automático queda apagado.
            satisfactionSurveyEnabled: false,
            crmDailyDigest: false,
            massMessagingEnabled: false,
            brandColor: basic ? "#0f766e" : "#4f46e5",
            googleReviewUrl: "https://g.page/r/demo-zensya/review",
            websiteUrl: "https://zensya.cl",
            instagramUrl: "https://instagram.com/zensya.cl",
            professionalPayoutClinicPercentage: 40,
            professionalPayoutSiiPercentage: 15.25,
            crmQuickReplies: [
              { title: "Horarios", text: "Atendemos de lunes a viernes de 8:00 a 20:00. ¿Te ayudo a agendar?" },
              { title: "Ubicación", text: `Estamos en ${c.address}.` },
              { title: "Convenios", text: "Trabajamos con Isapre Colmena, Banmédica y convenios de empresa. Cuéntame cuál tienes." },
            ],
          },
        },
        subscription: {
          create: {
            planKey: c.plan,
            aiModules: basic ? {} : { notes: 6, summary: 6, crm_agent: 1, contact_center: 1, reports: 1, controller: 1 },
            notes: "Cuenta de demostración",
          },
        },
      },
    });
    clinics[key] = c.id;
    // Chat web del sitio (sin conexión a Meta: la demo no envía nada a pacientes reales).
    await prisma.webChatSettings.create({ data: { clinicId: c.id, publicKey: c.webChatKey } }).catch(() => null);
  }

  log("Base", "cuentas del equipo");
  const professions = await prisma.profession.findMany({ where: { clinicId: null }, select: { id: true, slug: true } });
  const professionId = (slug: string) => professions.find((p) => p.slug === slug)?.id ?? null;

  for (const u of STAFF) {
    await prisma.user.create({
      data: {
        id: u.id,
        email: u.email,
        name: `${u.firstName} ${u.lastName}`,
        passwordHash,
        mustChangePassword: false,
        role: u.role,
        permissions: u.role === "DOCTOR" ? DOCTOR_PERMISSIONS : [],
        status: "ACTIVE",
        emailVerified: new Date(),
        profile: {
          create: {
            firstName: u.firstName,
            lastName: u.lastName,
            phone: "+56 9 0000 0000",
            rut: u.doctor ? formatRut(u.doctor.rutBody) : null,
          },
        },
        clinicMemberships: { create: u.clinics.map((k) => ({ clinicId: CLINICS[k].id, status: "ACTIVE" as const })) },
        ...(u.doctor
          ? {
              doctorProfile: {
                create: {
                  rut: formatRut(u.doctor.rutBody),
                  rutNormalized: normalizeRut(u.doctor.rutBody),
                  specialty: u.doctor.specialty,
                  professionId: professionId(u.doctor.professionSlug),
                  bio: `Profesional de demostración (${u.doctor.specialty}).`,
                  siiDelegationUntil: at(dayOffset(300), "23:59"),
                },
              },
            }
          : {}),
      },
    });
  }

  log("Base", "cargos (perfiles de acceso)");
  const ownerId = "demo_u_direccion";
  for (const u of STAFF.filter((s) => s.profile)) {
    for (const k of u.clinics) {
      const admin = { userId: k === "basica" ? "demo_u_admin_basica" : ownerId, role: "ADMIN", isSuperAdmin: false, clinicId: CLINICS[k].id };
      const proposal = proposeFromTemplate(u.profile!.template);
      const existing = await prisma.accessProfile.findFirst({ where: { clinicId: admin.clinicId, name: u.profile!.name } });
      const profile =
        existing ??
        (await PerfilesService.create(admin, {
          name: u.profile!.name,
          baseRole: proposal.baseRole as "SECRETARY" | "DOCTOR",
          permissions: proposal.permissions,
          homeVariant: proposal.homeVariant,
          hiddenModules: proposal.hiddenModules,
          template: u.profile!.template,
        }));
      // El cargo queda asignado en la primera sede de la persona (el usuario guarda un solo cargo).
      if (k === u.clinics[0]) await PerfilesService.assign(admin, u.id, profile.id);
    }
  }

  log("Base", "boxes, recursos, prestaciones y cajas");
  const boxes = {} as Ctx["boxes"];
  const treatments = {} as Ctx["treatments"];
  const registers = {} as Ctx["registers"];
  for (const k of Object.keys(CLINICS) as ClinicKey[]) {
    const clinicId = CLINICS[k].id;
    boxes[k] = {};
    for (const name of BOXES[k]) {
      const b = await prisma.box.create({ data: { clinicId, name } });
      boxes[k][name] = b.id;
    }
    treatments[k] = {};
    const specialties = k === "centro" ? Object.keys(TREATMENTS) : ["medicina"];
    for (const sp of specialties) {
      for (const t of TREATMENTS[sp]) {
        const row = await prisma.treatment.create({ data: { clinicId, name: t.name, price: t.price, fonasaCode: t.fonasa ?? null } });
        treatments[k][t.key] = { id: row.id, name: t.name, price: t.price };
      }
    }
    const reg = await prisma.cashRegister.create({ data: { clinicId, name: "Caja recepción" } });
    registers[k] = reg.id;
  }
  // Recursos: equipos que se reservan junto con la cita.
  const centro = CLINICS.centro.id;
  const laser = await prisma.resource.create({ data: { clinicId: centro, name: "Equipo láser Q-Switch", kind: "EQUIPMENT", notes: "Mantención cada 6 meses." } });
  await prisma.resource.create({ data: { clinicId: centro, name: "Sillón dental", kind: "EQUIPMENT", boxId: boxes.centro["Box Dental"] } });
  await prisma.resource.create({ data: { clinicId: centro, name: "Electroestimulador TENS", kind: "EQUIPMENT", notes: "Sala kine." } });
  await prisma.treatmentResource
    .create({ data: { treatmentId: treatments.centro.der_laser.id, resourceId: laser.id } })
    .catch(() => null);

  const doctorBox: Ctx["doctorBox"] = {};
  for (const [doctorId, byClinic] of Object.entries(DOCTOR_BOX)) {
    doctorBox[doctorId] = {};
    for (const [k, name] of Object.entries(byClinic) as [ClinicKey, string][]) doctorBox[doctorId][k] = boxes[k][name];
  }

  return {
    passwordHash,
    clinics,
    doctorBox,
    boxes,
    treatments,
    registers,
    ownerId,
    adminBasicaId: "demo_u_admin_basica",
    recepcionId: "demo_u_recepcion",
  };
}
