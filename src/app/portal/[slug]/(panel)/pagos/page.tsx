import ZensyaLogo from "@/presentation/portal/ZensyaLogo";
import { PAYMENT_STATUS, clp, shortDate } from "@/presentation/portal/format";
import { PortalService, requirePortalPage } from "@/server/portal/PortalService";
import PortalPayButton from "@/presentation/portal/PortalPayButton";
import { activePaymentConnection } from "@/server/payments/connections";

export const dynamic = "force-dynamic";

export default async function PortalPagos(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const ctx = await requirePortalPage(params.slug);
  const [payments, openSales, online] = await Promise.all([
    PortalService.payments(ctx),
    PortalService.openSales(ctx),
    activePaymentConnection(ctx.clinic.clinicId).catch(() => null),
  ]);
  const pending = payments.filter((p) => p.status === "PENDING");
  const pendingTotal = pending.reduce((sum, p) => sum + p.amount, 0) + openSales.reduce((sum, s) => sum + s.balance, 0);
  const pendingCount = pending.length + openSales.length;
  const paidTotal = payments.filter((p) => p.status === "PAID").reduce((sum, p) => sum + p.amount, 0);

  return (
    <section className="view" aria-label="Pagos">
      <div className="page-head">
        <div>
          <span className="tag">Pagos</span>
          <h1>
            Tus pagos, <span className="accent">claros</span>
          </h1>
          <p className="lead">Lo que tienes pendiente y lo que ya pagaste.</p>
        </div>
      </div>

      <div className="grid g-2">
        <div className="card">
          <div className="card-h">
            <h2>Pendiente</h2>
            <span className={`st ${pendingCount ? "warn" : "ok"}`}>{pendingCount ? `${pendingCount} por pagar` : "Al día"}</span>
          </div>
          <b className="num" style={{ font: "700 44px/1 var(--zs-font-display)", letterSpacing: "-1.5px" }}>
            {clp(pendingTotal)}
          </b>
          <p className="small" style={{ marginTop: 10 }}>
            {!pendingCount ? "No tienes nada por pagar." : online && openSales.length ? "Puedes pagar en línea aquí abajo o en recepción." : "Puedes pagar en recepción en tu próxima atención."}
          </p>
        </div>
        <div className="card">
          <div className="card-h">
            <h2>Pagado</h2>
          </div>
          <b className="num" style={{ font: "700 44px/1 var(--zs-font-display)", letterSpacing: "-1.5px" }}>
            {clp(paidTotal)}
          </b>
          <p className="small" style={{ marginTop: 10 }}>
            {payments.length} registro{payments.length === 1 ? "" : "s"} en total.
          </p>
        </div>
      </div>

      {openSales.length ? (
        <div className="card">
          <div className="card-h">
            <h2>Cuentas por pagar</h2>
            {online ? <span className="st ok">Pago en línea</span> : null}
          </div>
          <div className="table">
            {openSales.map((s) => (
              <div className="trow" key={s.id}>
                <span className="t-date num">{shortDate(s.date)}</span>
                <b>{s.concept}</b>
                <span className="t-sub num">{clp(s.balance)}</span>
                <span className="end">{online ? <PortalPayButton slug={params.slug} saleId={s.id} /> : <span className="st warn">Pagar en recepción</span>}</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="card">
        <div className="card-h">
          <h2>Detalle</h2>
        </div>
        {payments.length ? (
          <div className="table">
            <div className="trow head">
              <span>Fecha</span>
              <span>Concepto</span>
              <span>Monto</span>
              <span className="end">Estado</span>
            </div>
            {payments.map((p) => {
              const st = PAYMENT_STATUS[p.status];
              return (
                <div className="trow" key={p.id}>
                  <span className="t-date num">{shortDate(p.date)}</span>
                  <b>{p.concept}</b>
                  <span className="t-sub num">{clp(p.amount)}</span>
                  <span className="end">
                    <span className={`st ${st.tone}`}>{st.label}</span>
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty">
            <ZensyaLogo size={44} />
            <b>Aún no tienes pagos registrados</b>
          </div>
        )}
      </div>
    </section>
  );
}
