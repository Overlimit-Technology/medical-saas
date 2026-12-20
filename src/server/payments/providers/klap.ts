import { PaymentProviderError, type PaymentProvider } from "../types";
import { simulatedPaymentProvider } from "./simulated";

/**
 * 3.1 · Adaptador de Klap (PREPARADO).
 * Klap no tiene documentación pública de su API de pagos en línea ni de sus terminales. El adaptador cumple la
 * interfaz completa y hoy funciona solo en modo simulado (KLAP_MODE=simulado), para probar pantallas y flujos.
 *
 * TODO(klap) cuando lleguen la documentación y el ambiente de pruebas (contrato comercial pendiente):
 * - Autenticación: ¿API key por comercio (KLAP_API_KEY por clínica, cifrada en PaymentConnection) u OAuth?
 * - Pago en línea: endpoint para crear la orden/enlace, formato de la URL de retorno y expiración.
 * - Webhook: formato del cuerpo, cabecera de firma y algoritmo (HMAC) → /api/payments/webhook/klap.
 * - Consulta de estado por id y por referencia del comercio.
 * - Devoluciones totales y parciales: endpoint, plazos y si son asíncronas.
 * - Terminales (Klap POS): listar, enviar cobro, cancelar y su webhook.
 * - Ambiente: KLAP_BASE_URL de sandbox y producción.
 */
export const klapMode = () => (process.env.KLAP_MODE?.trim().toLowerCase() === "simulado" ? "simulado" : "real");

const notReady = () =>
  new PaymentProviderError("Klap todavía no está habilitado: falta su documentación y ambiente de pruebas. Usa Mercado Pago o el registro manual.", "NOT_READY", 501);

export function klapProvider(input: { origin: string }): PaymentProvider {
  if (klapMode() === "simulado") return { ...simulatedPaymentProvider({ origin: input.origin }), key: "klap" };
  return {
    key: "klap",
    async createOnlineCharge() {
      throw notReady();
    },
    async getPayment() {
      throw notReady();
    },
    async findByReference() {
      throw notReady();
    },
    async refund() {
      throw notReady();
    },
    terminals: () => null,
  };
}
