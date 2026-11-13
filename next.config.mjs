/** @type {import('next').NextConfig} */

// Rutas viejas -> rutas nuevas (rediseño, arquitectura.md sección 8). Corren antes del middleware
// y conservan los parámetros. Son temporales (307) mientras dura el rediseño, para que el navegador
// no las guarde para siempre si alguna cambia otra vez.
const RENAMES = [
  ["/dashboard/secretary", "/agenda"],
  // Sesión 5: llegada, demora, avisar y cobrar están en el panel de la cita de la Agenda.
  ["/sala-de-espera", "/agenda"],
  ["/dashboard/admin", "/inicio"],
  ["/dashboard", "/inicio"],
  ["/clinic-dashboard", "/configuracion/sede"],
  ["/patients", "/pacientes"],
  ["/clinical-visits", "/atenciones"],
  ["/consultation", "/atenciones"],
  ["/asistente-ia", "/dictado"],
  ["/crm", "/interesados"],
  ["/leads", "/interesados"],
  ["/chat-meta", "/mensajes"],
  ["/gestion-usuarios", "/equipo"],
  ["/usuarios", "/equipo"],
  ["/doctors", "/equipo"],
  ["/boxes", "/configuracion/boxes"],
  ["/treatments", "/configuracion/tratamientos"],
  ["/form-templates", "/plantillas"],
  ["/profile", "/configuracion"],
  ["/mi-cuenta", "/configuracion"],
  ["/notifications", "/notificaciones"],
  ["/select-clinic", "/elegir-sede"],
  ["/change-password", "/cambiar-clave"],
  // Sesión 9: el portal real se abre con el enlace personal que se crea desde la ficha (/portal/[token]).
  ["/portal-paciente", "/pacientes"],
];

const nextConfig = {
  async redirects() {
    return RENAMES.flatMap(([from, to]) => [
      { source: from, destination: to, permanent: false },
      { source: `${from}/:path*`, destination: `${to}/:path*`, permanent: false },
    ]);
  },
};

export default nextConfig;
