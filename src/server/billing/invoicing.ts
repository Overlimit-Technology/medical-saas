/**
 * 3.5 · Punto de integración de la factura de la suscripción.
 * Hoy Flow emite el documento según la configuración de la cuenta Flow de Zensya (cobros con tarjeta), y los
 * pagos manuales se facturan fuera de la app. La emisión propia ante el SII queda fuera de alcance.
 * Para conectar un emisor: implementar InvoiceIssuer y devolver el folio o la URL del documento; se guarda en
 * SubscriptionCharge.invoiceRef y se muestra en el comprobante.
 */
export type InvoiceRequest = { chargeId: string; paymentId: string; source: "MANUAL" | "FLOW" };

export interface InvoiceIssuer {
  issue(req: InvoiceRequest): Promise<string | null>;
}

const noIssuer: InvoiceIssuer = {
  async issue() {
    return null;
  },
};

let issuer: InvoiceIssuer = noIssuer;

/** Para tests o para conectar un emisor real más adelante. */
export function setInvoiceIssuer(next: InvoiceIssuer | null) {
  issuer = next ?? noIssuer;
}

export function issueInvoice(req: InvoiceRequest): Promise<string | null> {
  return issuer.issue(req);
}
