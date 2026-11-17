/**
 * Proveedor POS: la interfaz que debe cumplir cualquier integración (Transbank, Getnet, etc.).
 * El navegador nunca habla con el proveedor: solo este backend, con credenciales del entorno.
 *
 * Mientras no estén la documentación y las credenciales del proveedor real, se usa el SIMULADO,
 * que responde por el mismo camino que un webhook y permite probar todos los casos:
 *   monto terminado en 1 -> rechazado          monto terminado en 3 -> cancelado en la máquina
 *   monto terminado en 2 -> nunca responde     monto terminado en 4 -> aprobado con webhook duplicado
 *   monto terminado en 5 -> aprobado TARDE (después del timeout)      otro -> aprobado
 */
export type PosResult = {
  providerId: string;
  eventId: string;
  status: "APPROVED" | "REJECTED" | "CANCELLED" | "ERROR";
  message?: string;
  authCode?: string;
  last4?: string;
  cardType?: "DEBIT" | "CREDIT";
};

export interface PosProvider {
  name: string;
  /** Envía el cobro al terminal. Devuelve el id de la transacción en el proveedor. */
  charge(input: { terminalId: string; amount: number; reference: string; idempotencyKey: string }): Promise<{ providerId: string }>;
  /** Consulta el estado (para proveedores sin webhook o para conciliar). null = sigue pendiente. */
  status(providerId: string): Promise<PosResult | null>;
  /** Reversa o anulación, si el proveedor la permite. */
  reverse(providerId: string): Promise<{ ok: boolean; message?: string }>;
  /** Estado del terminal, si el proveedor lo informa. */
  terminalStatus(terminalId: string): Promise<"ONLINE" | "OFFLINE" | "UNKNOWN">;
}

type Sim = { amount: number; terminalId: string; createdAt: number; result: PosResult | null };
const g = globalThis as unknown as { zsPosSim?: Map<string, Sim> };
const store = (g.zsPosSim ??= new Map<string, Sim>());

const simDelay = () => Number(process.env.POS_SIM_DELAY_MS ?? 2500);
export const POS_TIMEOUT_MS = Number(process.env.POS_TIMEOUT_MS ?? 90_000);

function outcome(providerId: string, amount: number): PosResult | null {
  const last = amount % 10;
  const base = { providerId, eventId: `evt_${providerId}` };
  if (last === 1) return { ...base, status: "REJECTED", message: "Tarjeta rechazada por el emisor." };
  if (last === 2) return null;
  if (last === 3) return { ...base, status: "CANCELLED", message: "Cancelado en la máquina." };
  return { ...base, status: "APPROVED", authCode: String(100000 + (amount % 899999)), last4: String(1000 + (amount % 8999)), cardType: amount % 2 === 0 ? "DEBIT" : "CREDIT" };
}

/** Proveedor simulado. `deliver` es quien recibe el resultado (el mismo manejador del webhook). */
export function simulatedProvider(deliver: (result: PosResult) => Promise<unknown>): PosProvider {
  return {
    name: "simulado",
    async charge({ terminalId, amount, idempotencyKey }) {
      if (terminalId.toUpperCase().includes("OFF")) throw new Error("El terminal no responde.");
      const providerId = `sim_${idempotencyKey}`;
      if (store.has(providerId)) return { providerId };
      const sim: Sim = { amount, terminalId, createdAt: Date.now(), result: null };
      store.set(providerId, sim);
      const result = outcome(providerId, amount);
      const late = amount % 10 === 5;
      if (result) {
        setTimeout(() => {
          sim.result = result;
          void deliver(result).catch(() => undefined);
          if (amount % 10 === 4) void deliver(result).catch(() => undefined); // webhook duplicado
        }, late ? POS_TIMEOUT_MS + simDelay() : simDelay());
      }
      return { providerId };
    },
    async status(providerId) {
      return store.get(providerId)?.result ?? null;
    },
    async reverse(providerId) {
      const sim = store.get(providerId);
      if (!sim?.result || sim.result.status !== "APPROVED") return { ok: false, message: "La transacción no está aprobada." };
      return { ok: true };
    },
    async terminalStatus(terminalId) {
      return terminalId.toUpperCase().includes("OFF") ? "OFFLINE" : "ONLINE";
    },
  };
}
