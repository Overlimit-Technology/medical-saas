import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { canAccessRoute, homePathFor } from "@/lib/navigation";

function base64urlToUint8Array(b64url: string) {
  const b64 = b64url.replaceAll("-", "+").replaceAll("_", "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  const str = atob(b64 + pad);
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i);
  return bytes;
}

function uint8ToBase64Url(bytes: Uint8Array) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  const b64 = btoa(bin);
  return b64.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function hmacSha256Base64Url(message: string, secret: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return uint8ToBase64Url(new Uint8Array(sig));
}

type SignedPayload = {
  exp?: unknown;
  userId?: unknown;
  role?: unknown;
  isSuperAdmin?: unknown;
  permissions?: unknown;
  usesNewPlatform?: unknown;
  clinicId?: unknown;
  setAt?: unknown;
  mustChangePassword?: unknown;
};

async function readSignedCookiePayload(
  value: string | undefined,
  secret: string
): Promise<SignedPayload | null> {
  if (!value) return null;

  const [payloadB64, sig] = value.split(".");
  if (!payloadB64 || !sig) return null;

  const expected = await hmacSha256Base64Url(payloadB64, secret);
  if (expected !== sig) return null;

  const payloadBytes = base64urlToUint8Array(payloadB64);
  const payloadJson = new TextDecoder().decode(payloadBytes);

  let payload: SignedPayload;
  try {
    payload = JSON.parse(payloadJson);
  } catch {
    return null;
  }

  const exp = Number(payload?.exp);
  if (!Number.isFinite(exp)) return null;

  const now = Math.floor(Date.now() / 1000);
  if (exp <= now) return null;

  return payload;
}

function isValidSessionPayload(
  payload: SignedPayload | null
): payload is { userId: string; exp: number; role?: unknown; mustChangePassword?: unknown } {
  return !!payload && typeof payload.userId === "string" && typeof payload.exp === "number";
}

function isValidClinicPayload(
  payload: SignedPayload | null,
  expectedUserId: string
): payload is { userId: string; clinicId: string; exp: number; setAt?: unknown } {
  return (
    !!payload &&
    typeof payload.userId === "string" &&
    payload.userId === expectedUserId &&
    typeof payload.clinicId === "string" &&
    payload.clinicId.length > 0 &&
    typeof payload.exp === "number"
  );
}

const PROTECTED_PREFIXES = [
  "/super-admin",
  "/inicio",
  "/sin-acceso",
  "/agenda",
  "/appointments",
  "/caja",
  "/pacientes",
  "/seguimiento",
  "/atenciones",
  "/dictado",
  "/mensajes",
  "/tareas",
  "/interesados",
  "/chat",
  "/mis-boletas",
  "/liquidaciones",
  "/reportes",
  "/equipo",
  "/vacaciones",
  "/configuracion",
  "/plantillas",
  "/notificaciones",
  "/portal-paciente",
];

function getPermissions(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function roleHomePath(role: unknown, isSuperAdmin: boolean) {
  // Un solo Inicio para todos (arquitectura.md): /inicio. El super admin va a su consola.
  // Mismo mapeo que /api/clinics/select.
  return homePathFor(typeof role === "string" ? role : null, isSuperAdmin);
}

function resolveLegacySoftwarePath() {
  const legacyUrl = process.env.LEGACY_SOFTWARE_URL?.trim();
  return legacyUrl && legacyUrl.length > 0 ? legacyUrl : "/legacy-access";
}

function shouldRedirectToLegacy(payload: SignedPayload | null) {
  return !!payload && payload.isSuperAdmin !== true && payload.usesNewPlatform === false;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const secret = process.env.SESSION_SECRET;
  if (!secret) return NextResponse.next();

  const sessionCookie = req.cookies.get("mg_session")?.value;
  const sessionPayload = await readSignedCookiePayload(sessionCookie, secret);
  const hasValidSession = isValidSessionPayload(sessionPayload);

  const clinicCookie = req.cookies.get("mg_clinic")?.value;
  const clinicPayload = hasValidSession
    ? await readSignedCookiePayload(clinicCookie, secret)
    : null;

  const hasValidClinic = hasValidSession
    ? isValidClinicPayload(clinicPayload, sessionPayload.userId)
    : false;

  const isSuperAdmin = sessionPayload?.isSuperAdmin === true;
  const roleHome = roleHomePath(sessionPayload?.role, isSuperAdmin);
  const permissions = getPermissions(sessionPayload?.permissions);
  const mustChangePassword = hasValidSession && sessionPayload?.mustChangePassword === true;
  const shouldUseLegacy = hasValidSession && shouldRedirectToLegacy(sessionPayload);

  if (shouldUseLegacy && pathname !== "/legacy-access") {
    const legacyPath = resolveLegacySoftwarePath();
    if (/^https?:\/\//.test(legacyPath)) {
      return NextResponse.redirect(legacyPath);
    }
    const url = req.nextUrl.clone();
    url.pathname = legacyPath;
    return NextResponse.redirect(url);
  }

  // Pantalla del software antiguo: solo para cuentas que todavía no usan la plataforma nueva.
  if (pathname.startsWith("/legacy-access")) {
    if (shouldUseLegacy || !hasValidSession) return shouldUseLegacy ? NextResponse.next() : NextResponse.redirect(new URL("/", req.url));
    const url = req.nextUrl.clone();
    url.pathname = mustChangePassword ? "/cambiar-clave" : hasValidClinic || isSuperAdmin ? roleHome : "/elegir-sede";
    return NextResponse.redirect(url);
  }

  if (pathname === "/" || pathname === "/login") {
    if (hasValidSession) {
      const url = req.nextUrl.clone();
      url.pathname =
        mustChangePassword
          ? "/cambiar-clave"
          : hasValidClinic || isSuperAdmin
            ? roleHome
            : "/elegir-sede";
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  if (pathname === "/cambiar-clave") {
    if (!hasValidSession) {
      const url = req.nextUrl.clone();
      url.pathname = "/";
      return NextResponse.redirect(url);
    }
    if (!mustChangePassword) {
      const url = req.nextUrl.clone();
      url.pathname = hasValidClinic || isSuperAdmin ? roleHome : "/elegir-sede";
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  if (pathname === "/elegir-sede") {
    if (!hasValidSession) {
      const url = req.nextUrl.clone();
      url.pathname = "/";
      return NextResponse.redirect(url);
    }
    if (mustChangePassword) {
      const url = req.nextUrl.clone();
      url.pathname = "/cambiar-clave";
      return NextResponse.redirect(url);
    }
    if (isSuperAdmin) {
      const url = req.nextUrl.clone();
      url.pathname = roleHome;
      return NextResponse.redirect(url);
    }
    if (hasValidClinic) {
      const url = req.nextUrl.clone();
      url.pathname = roleHome;
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  if (PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    if (!hasValidSession) {
      const url = req.nextUrl.clone();
      url.pathname = "/";
      return NextResponse.redirect(url);
    }
    if (mustChangePassword) {
      const url = req.nextUrl.clone();
      url.pathname = "/cambiar-clave";
      return NextResponse.redirect(url);
    }
    if (!hasValidClinic && !isSuperAdmin) {
      const url = req.nextUrl.clone();
      url.pathname = "/elegir-sede";
      return NextResponse.redirect(url);
    }

    if (pathname.startsWith("/super-admin") && !isSuperAdmin) {
      const url = req.nextUrl.clone();
      url.pathname = roleHome;
      return NextResponse.redirect(url);
    }

    // Una sola lista de reglas (src/lib/navigation.ts): si la pantalla no está en el menú de la persona,
    // la ruta muestra "no tienes acceso" con un botón para volver al inicio.
    const allowed = canAccessRoute(pathname, {
      role: typeof sessionPayload?.role === "string" ? sessionPayload.role : null,
      permissions,
      isSuperAdmin,
    });
    if (allowed === false) {
      const url = req.nextUrl.clone();
      url.pathname = "/sin-acceso";
      url.search = "";
      url.searchParams.set("desde", pathname);
      return NextResponse.redirect(url);
    }

    return NextResponse.next();
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/cambiar-clave",
    "/elegir-sede",
    "/super-admin/:path*",
    "/inicio/:path*",
    "/sin-acceso",
    "/agenda/:path*",
    "/appointments/:path*",
    "/caja/:path*",
    "/pacientes/:path*",
    "/seguimiento/:path*",
    "/atenciones/:path*",
    "/dictado/:path*",
    "/mensajes/:path*",
    "/tareas/:path*",
    "/interesados/:path*",
    "/chat/:path*",
    "/mis-boletas/:path*",
    "/liquidaciones/:path*",
    "/reportes/:path*",
    "/equipo/:path*",
    "/vacaciones/:path*",
    "/configuracion/:path*",
    "/plantillas/:path*",
    "/notificaciones/:path*",
    "/portal-paciente/:path*",
    "/legacy-access/:path*",
  ],
};
