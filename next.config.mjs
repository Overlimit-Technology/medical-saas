/** @type {import('next').NextConfig} */

// Rutas viejas -> rutas nuevas (rediseño, arquitectura.md sección 8). Corren antes de src/proxy.ts
// y conservan los parámetros. Son temporales (307) mientras dura el rediseño, para que el navegador
// no las guarde para siempre si alguna cambia otra vez.
const RENAMES = [
  ["/dashboard/secretary", "/agenda"],
  // Sesión 5: llegada, demora, avisar y cobrar están en el panel de la cita de la Agenda.
  ["/sala-de-espera", "/agenda"],
  ["/dashboard/admin", "/inicio"],
  ["/dashboard", "/inicio"],
  ["/clinic-dashboard/clinica", "/configuracion/sede"],
  ["/clinic-dashboard", "/inicio"],
  ["/patients", "/pacientes"],
  ["/clinical-visits", "/atenciones"],
  ["/consultation", "/atenciones"],
  ["/asistente-ia", "/dictado"],
  // CRM fase 1: Interesados y Mensajes viven en el CRM (/crm es su inicio y ya no redirige).
  ["/leads", "/crm/interesados"],
  ["/interesados", "/crm/interesados"],
  ["/chat-meta", "/crm/conversaciones"],
  ["/mensajes", "/crm/conversaciones"],
  ["/gestion-usuarios", "/equipo"],
  ["/usuarios", "/equipo"],
  ["/doctors", "/equipo"],
  ["/boxes", "/configuracion/boxes"],
  ["/treatments", "/configuracion/tratamientos"],
  ["/form-templates", "/plantillas"],
  ["/profile", "/mi-cuenta"],
  ["/notifications", "/notificaciones"],
  ["/select-clinic", "/elegir-sede"],
  ["/change-password", "/cambiar-clave"],
  // Portal del paciente: su configuración (cuentas por sede) vive en Configuración.
  ["/portal-paciente", "/configuracion/portal"],
];

const nextConfig = {
  // De fábrica, `next dev` escribe un AGENTS.md con órdenes para asistentes de IA y sus avisos de versión nueva pueden
  // detener una compilación. Las reglas del proyecto están en CLAUDE.md y las fallas se revisan con `npm audit`.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // Memoria al compilar: con el tope de fábrica de Node (2 GB en un equipo de 8, como la máquina estándar de Vercel) la
    // compilación se cae. Por eso el comando `build` sube el tope a 4 GB y aquí cada etapa va en su propio proceso, que
    // suelta su memoria al terminar (Next no lo hace solo cuando hay una función `webpack`, como la de abajo).
    webpackBuildWorker: true,
    webpackMemoryOptimizations: true,
    // Los tipos se revisan dentro de Next: el `tsc` suelto, que es lo de fábrica, no recibe ese tope y se cae. Al pasar a
    // TypeScript 7 hay que quitar esta línea.
    useTypeScriptCli: false,
    // Como src/proxy.ts revisa todos los pedidos a la API, Next guarda en memoria lo que se sube y, sobre su tope (10 MB),
    // lo entrega CORTADO y sin dar error. Tiene que ser mayor que el archivo más pesado que acepta la app
    // (DICOM_MAX_INSTANCE_BYTES, 100 MB). En Vercel lo pesado sube directo al almacenamiento y no pasa por aquí.
    proxyClientMaxBodySize: "110mb",
    // Volver a una página vista hace menos de 30 segundos la muestra al tiro, igual que con Next 14 (desde la 15 el
    // valor de fábrica es 0 y cada paso por el menú espera al servidor).
    staleTimes: { dynamic: 30 },
  },
  // PA18 · Cornerstone3D (visor DICOM): los decodificadores WASM son módulos de Emscripten que mencionan `fs` y
  // `path` solo para Node; en el navegador no se usan. Los .wasm se sirven como archivos del propio dominio.
  webpack(config, { isServer }) {
    if (!isServer) {
      config.resolve.fallback = { ...(config.resolve.fallback ?? {}), fs: false, path: false, crypto: false };
    }
    config.experiments = { ...(config.experiments ?? {}), asyncWebAssembly: true, topLevelAwait: true };
    config.module.rules.push({ test: /\.wasm$/, type: "asset/resource" });
    return config;
  },
  async headers() {
    // Ningún otro sitio puede mostrar Zensya dentro del suyo para engañar a alguien. Excepciones: el chat y los formularios
    // que las clínicas ponen en su propia página (`/chat-sitio/…` y `/f/…`).
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        source: "/((?!chat-sitio/|f/).*)",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        ],
      },
    ];
  },
  async redirects() {
    return RENAMES.flatMap(([from, to]) => [
      { source: from, destination: to, permanent: false },
      { source: `${from}/:path*`, destination: `${to}/:path*`, permanent: false },
    ]);
  },
};

export default nextConfig;
