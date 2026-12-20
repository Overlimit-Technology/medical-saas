import { NextResponse } from "next/server";
import { checkEncryptionKey } from "@/lib/secretBox";
import { crmModeInfo } from "@/server/chat-meta/crmMode";
import { MetaChatService } from "@/server/chat-meta/MetaChatService";
import {
  getMetaEnvStatus,
  getPagesLoginConfigId,
  getPublicEmbeddedSignupConfig,
  getPublicPagesLoginConfig,
  isSignupTestMode,
} from "@/server/chat-meta/metaEnv";
import { listClinicConnections, toPublicConnection, type PublicMetaConnection } from "@/server/chat-meta/metaConnections";
import { errorResponse, requireMetaAdmin } from "@/server/chat-meta/metaApi";
import { channelMonthlyFee } from "@/lib/meta/channelNumbers";
import { loadSubscription } from "@/server/plans/EntitlementsService";

export const dynamic = "force-dynamic";

const DEMO_DETAILS: Record<string, Partial<PublicMetaConnection>> = {
  WHATSAPP: { displayPhoneNumber: "+56 9 0000 0100", verifiedName: "Clínica Demo", wabaId: "demo", phoneNumberId: "demo" },
  INSTAGRAM: { instagramUsername: "clinica.demo", pageName: "Clínica Demo", instagramAccountId: "demo" },
  MESSENGER: { pageName: "Clínica Demo", pageId: "demo" },
};

const DEMO_ERRORS: Record<string, string> = {
  WHATSAPP: "Meta indica que +56 9 0000 0100 ya está registrado en otra cuenta. Elimínalo de esa cuenta o usa otro número y vuelve a intentarlo.",
  INSTAGRAM: "No se autorizó la gestión de mensajes de Instagram. Vuelve a conectar y acepta todos los permisos que pide Meta.",
  MESSENGER: "El permiso caducó, por ejemplo porque cambió la contraseña de Facebook del administrador. Reconecta para seguir recibiendo mensajes.",
};

async function demoConnections(clinicId: string): Promise<Array<PublicMetaConnection & { demoStep: number }>> {
  const { getDemoConnections } = await import("@/server/chat-meta/demo/demoData");
  const rows = await getDemoConnections(clinicId);
  return rows.map((row) => ({
    id: `demo-${row.channel.toLowerCase()}`,
    channel: row.channel,
    status: row.state === "CONNECTING" ? "PENDING" : row.state,
    wabaId: null,
    phoneNumberId: null,
    businessId: null,
    displayPhoneNumber: null,
    verifiedName: null,
    pageId: null,
    pageName: null,
    instagramAccountId: null,
    instagramUsername: null,
    webhookSubscribed: row.state === "CONNECTED",
    numberRegistered: row.state === "CONNECTED",
    connectedAt: row.state === "CONNECTED" ? row.updatedAt.toISOString() : null,
    lastEventAt: null,
    lastError: row.state === "ERROR" ? DEMO_ERRORS[row.channel] : null,
    lastErrorAt: row.state === "ERROR" ? row.updatedAt.toISOString() : null,
    hasToken: row.state === "CONNECTED",
    tokenProblem: null,
    tokenExpiresAt: null,
    revokedAt: null,
    revokedReason: null,
    ...DEMO_DETAILS[row.channel],
    demoStep: row.step,
  }));
}

// Estado y diagnostico de las conexiones de Meta (WhatsApp, Instagram, Messenger) de la sede. Solo ADMIN. Sin tokens.
export async function GET(req: Request) {
  try {
    const session = await requireMetaAdmin(req, { mutating: false });
    const mode = crmModeInfo();
    // Actividad (limite de plantillas y ultimo mensaje recibido): si Mongo no esta disponible no bloquea la pantalla.
    const activity = () => MetaChatService.channelActivity(session.clinicId).catch(() => null);

    if (mode.demo) {
      // Asegura la siembra del prototipo (conexiones simuladas incluidas).
      await MetaChatService.listConversations(session.clinicId, session.userId);
      return NextResponse.json({
        ok: true,
        mode,
        configured: true,
        missing: [],
        problems: [],
        keyProblem: null,
        embeddedSignup: null,
        pagesLogin: null,
        pagesLoginMissing: false,
        testMode: false,
        activity: await activity(),
        connections: await demoConnections(session.clinicId),
      });
    }

    const env = getMetaEnvStatus();
    const rows = await listClinicConnections(session.clinicId);
    // 2.3: precio mensual de cada canal en el plan de la sede (0 = incluido).
    const planKey = (await loadSubscription(session.clinicId).catch(() => null))?.planKey ?? null;
    const channelPricing = { WHATSAPP: 0, INSTAGRAM: channelMonthlyFee(planKey, "INSTAGRAM"), MESSENGER: channelMonthlyFee(planKey, "MESSENGER") };
    const key = checkEncryptionKey();
    return NextResponse.json({
      ok: true,
      mode,
      configured: env.configured,
      // Solo nombres de variables y su proposito; nunca valores.
      missing: env.missing,
      problems: env.problems,
      keyProblem: key.ok ? null : key.message,
      embeddedSignup: getPublicEmbeddedSignupConfig(),
      pagesLogin: getPublicPagesLoginConfig(),
      pagesLoginMissing: !getPagesLoginConfigId(),
      // Solo fuera de produccion y con el Graph falso: la interfaz ofrece simular el flujo de Meta.
      testMode: isSignupTestMode(),
      activity: await activity(),
      channelPricing,
      connections: rows.map(toPublicConnection),
    });
  } catch (error) {
    return errorResponse(error, "No se pudo cargar el estado de la conexion con Meta.");
  }
}
