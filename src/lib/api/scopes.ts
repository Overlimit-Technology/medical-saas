/** F-062 · Permisos de una llave de la API (solo lectura en esta versión, sin datos clínicos). */
export const API_SCOPES = [
  { key: "patients:read", label: "Leer pacientes", hint: "Nombre, RUT, contacto, fecha de nacimiento. Nunca fichas ni diagnósticos." },
  { key: "appointments:read", label: "Leer citas", hint: "Fecha, hora, estado, profesional y box. Sin notas." },
  { key: "reports:read", label: "Leer reportes", hint: "Citas, ingresos, tratamientos, insumos y sedes para Power BI, Excel o Google Sheets. Sin nombres de pacientes, RUT ni datos clínicos." },
  { key: "professionals:read", label: "Leer profesionales", hint: "Nombre de quienes atienden en la sede." },
] as const;
export type ApiScope = (typeof API_SCOPES)[number]["key"];
export const isApiScope = (s: string): s is ApiScope => API_SCOPES.some((x) => x.key === s);

/** zk_ + 40 caracteres base64url. */
export const API_KEY_PATTERN = /^zk_[A-Za-z0-9_-]{40}$/;
