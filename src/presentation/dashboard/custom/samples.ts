/**
 * Datos de ejemplo para las vistas previas de la galeria de widgets. No son datos de la clinica:
 * solo muestran como se ve cada widget en cada tamaño antes de añadirlo.
 */
import type { ListRow, MetricDef, MetricResult } from "@/lib/dashboard/catalog";

const BASE: Record<MetricDef["unit"], number> = { count: 128, money: 2_450_000, percent: 86, hours: 64, minutes: 7 };
const DAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const CATEGORIES = ["Kinesiología", "Medicina general", "Nutrición", "Psicología", "Dermatología"];

const LISTS: Record<string, ListRow[]> = {
  supplies_running_out: [
    { id: "1", primary: "Guantes talla M", secondary: "Alcanza para unos 6 días", meta: "3 caja", status: { label: "Pide ya", tone: "err" } },
    { id: "2", primary: "Alcohol gel", secondary: "Alcanza para unos 12 días", meta: "4 frasco", status: { label: "Se acaba", tone: "warn" } },
  ],
  upcoming_events: [
    { id: "1", primary: "Taller de espalda sana", secondary: "18:00 · 12 de 20 cupos", meta: "12 ene", status: { label: "Quedan 8", tone: "info" } },
    { id: "2", primary: "Charla de sueño", secondary: "19:30 · 15 de 15 cupos", meta: "20 ene", status: { label: "Lleno", tone: "ok" } },
  ],
  kine_room: [
    { id: "1", primary: "Camila Fernández", secondary: "Pedro Rojas · Box 2", meta: "09:00", status: { label: "En sesión · quedan 12 min", tone: "ok" } },
    { id: "2", primary: "Matías López", secondary: "Pedro Rojas · Box 1", meta: "09:45", status: { label: "Por llegar", tone: "off" } },
  ],
  patients_without_next: [
    { id: "1", primary: "Ana García", secondary: "Rehabilitación de rodilla", status: { label: "Hace 16 días", tone: "err" } },
    { id: "2", primary: "Luis Soto", secondary: "Dolor lumbar", status: { label: "Hace 9 días", tone: "warn" } },
  ],
  branch_comparison: [
    { id: "1", primary: "Santiago", secondary: "$4.200.000 · 71 % de ocupación", status: { label: "Sube 8 %", tone: "ok" } },
    { id: "2", primary: "Viña del Mar", secondary: "$2.900.000 · 54 % de ocupación", status: { label: "Baja 3 %", tone: "err" } },
  ],
};

export function sampleResult(def: MetricDef): MetricResult {
  const base = BASE[def.unit];
  switch (def.shape) {
    case "trend": {
      const wave = [0.62, 0.71, 0.66, 0.8, 0.74, 0.92, 1];
      return {
        shape: "trend",
        value: base,
        previous: Math.round(base * (def.higherIsBetter === false ? 1.12 : 0.88)),
        series: wave.map((k, i) => ({ label: DAYS[i], value: Math.round((base / 7) * k * (def.unit === "percent" ? 7 : 1)) })),
      };
    }
    case "snapshot":
      return { shape: "snapshot", value: base };
    case "breakdown": {
      if (def.id === "equipment_status")
        return { shape: "breakdown", total: 9, items: [{ label: "Al día", value: 6, color: "#1d9aa6" }, { label: "Por vencer", value: 2, color: "#e8a020" }, { label: "Vencidos", value: 1, color: "#e5484d" }] };
      const shares = [0.38, 0.26, 0.18, 0.11, 0.07];
      const items = shares.map((k, i) => ({ label: CATEGORIES[i], value: Math.round(base * k) }));
      return { shape: "breakdown", total: items.reduce((a, b) => a + b.value, 0), items };
    }
    case "list":
      if (LISTS[def.id]) return { shape: "list", total: LISTS[def.id].length, rows: LISTS[def.id] };
      return {
        shape: "list",
        total: 3,
        rows: [
          { id: "1", primary: "Camila Fernández", secondary: "Kinesiología · Box 2", meta: "09:00", status: { label: "Confirmada", tone: "ok" } },
          { id: "2", primary: "Matías López", secondary: "Medicina general · Box 1", meta: "10:30", status: { label: "Por confirmar", tone: "warn" } },
          { id: "3", primary: "Ana García", secondary: "Nutrición · Box 3", meta: "12:00", status: { label: "Confirmada", tone: "ok" } },
        ],
      };
    case "tool":
      // Las herramientas no tienen datos: muestran su propio contenido.
      return { shape: "snapshot", value: 0 };
  }
}
