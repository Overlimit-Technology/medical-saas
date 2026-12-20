// Servidor falso de Mercado Pago para desarrollo y tests (3.1). Nunca habla con Mercado Pago real.
// Imita: POST /oauth/token, GET /users/me, POST /checkout/preferences, GET /v1/payments/{id}, GET /v1/payments/search,
// POST /v1/payments/{id}/refunds, POST /v1/orders, GET /v1/orders/{id}, POST /v1/orders/{id}/cancel|refund,
// GET /terminals/v1/list. Control: POST /__control/pay {preferenceId,status}, POST /__control/order {id,status}.
// CLI: node tests/fakes/fakeMercadoPago.mjs [puerto]
import http from "node:http";
import { fileURLToPath } from "node:url";

export const FAKE_MP = { clientId: "fake-mp-client", clientSecret: "fake-mp-secret", code: "MP_CODE_OK", userId: 777000111 };

export function startFakeMercadoPago({ port = 4020 } = {}) {
  const state = { calls: [], tokens: new Set(), prefs: new Map(), payments: new Map(), orders: new Map(), idem: new Map(), counter: 0 };
  const json = (res, body, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const issue = () => {
    const access = `APP_USR-fake-${++state.counter}`;
    state.tokens.add(access);
    return { access_token: access, token_type: "bearer", expires_in: 15552000, scope: "offline_access read write", user_id: FAKE_MP.userId, refresh_token: `TG-fake-${state.counter}`, public_key: `APP_USR-pk-${state.counter}`, live_mode: false };
  };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? JSON.parse(raw) : null;
    const path = url.pathname;
    const idem = req.headers["x-idempotency-key"];
    state.calls.push({ method: req.method, path, query: Object.fromEntries(url.searchParams), body, idempotencyKey: idem ?? null });

    if (path === "/__control/pay" && req.method === "POST") {
      const pref = state.prefs.get(body.preferenceId);
      if (!pref) return json(res, { message: "pref not found" }, 404);
      const id = 900000000 + ++state.counter;
      const p = { id, status: body.status ?? "approved", status_detail: "accredited", transaction_amount: body.amount ?? pref.items[0].unit_price, transaction_amount_refunded: 0, external_reference: pref.external_reference, date_approved: new Date().toISOString(), payment_method_id: "visa", payment_type_id: "credit_card", card: { last_four_digits: "4242" }, authorization_code: "AUTH77" };
      state.payments.set(String(id), p);
      return json(res, p);
    }
    if (path === "/__control/order" && req.method === "POST") {
      const o = state.orders.get(body.id);
      if (!o) return json(res, { message: "order not found" }, 404);
      o.status = body.status;
      if (body.status === "processed") o.transactions.payments[0] = { ...o.transactions.payments[0], id: `PAY${++state.counter}`, status: "processed", payment_method: { type: body.cardType ?? "debit_card", id: "debvisa" } };
      return json(res, o);
    }

    if (path === "/oauth/token" && req.method === "POST") {
      if (body?.client_id !== FAKE_MP.clientId || body?.client_secret !== FAKE_MP.clientSecret) return json(res, { message: "invalid client" }, 401);
      if (body.grant_type === "authorization_code") {
        if (body.code !== FAKE_MP.code) return json(res, { message: "invalid_grant" }, 400);
        return json(res, issue());
      }
      if (body.grant_type === "refresh_token" && String(body.refresh_token ?? "").startsWith("TG-fake-")) return json(res, issue());
      return json(res, { message: "invalid_grant" }, 400);
    }

    const bearer = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (!state.tokens.has(bearer)) return json(res, { message: "invalid access token" }, 401);
    // Idempotencia: la misma clave devuelve la misma respuesta.
    if (idem && req.method === "POST" && state.idem.has(`${path}|${idem}`)) return json(res, state.idem.get(`${path}|${idem}`));
    const remember = (value) => {
      if (idem) state.idem.set(`${path}|${idem}`, value);
      return json(res, value, 201);
    };

    if (path === "/users/me") return json(res, { id: FAKE_MP.userId, nickname: "CLINICAPRUEBA", email: "pagos@clinica.test" });
    if (path === "/checkout/preferences" && req.method === "POST") {
      const item = body?.items?.[0];
      if (!item || item.currency_id !== "CLP" || !(item.unit_price > 0)) return json(res, { message: "invalid items" }, 400);
      const id = `${FAKE_MP.userId}-pref-${++state.counter}`;
      const pref = { id, ...body, init_point: `http://127.0.0.1:${server.address().port}/checkout/${id}` };
      state.prefs.set(id, pref);
      return remember(pref);
    }
    let m;
    if (path === "/v1/payments/search") {
      const ref = url.searchParams.get("external_reference");
      return json(res, { results: Array.from(state.payments.values()).filter((p) => p.external_reference === ref) });
    }
    if ((m = path.match(/^\/v1\/payments\/(\d+)\/refunds$/)) && req.method === "POST") {
      const p = state.payments.get(m[1]);
      if (!p || p.status !== "approved") return json(res, { message: "Payment not refundable" }, 400);
      const amount = body?.amount ?? p.transaction_amount - p.transaction_amount_refunded;
      if (amount > p.transaction_amount - p.transaction_amount_refunded) return json(res, { message: "Invalid refund amount" }, 400);
      p.transaction_amount_refunded += amount;
      if (p.transaction_amount_refunded >= p.transaction_amount) p.status = "refunded";
      return remember({ id: 500000 + ++state.counter, payment_id: p.id, amount, status: "approved" });
    }
    if ((m = path.match(/^\/v1\/payments\/(\d+)$/))) {
      const p = state.payments.get(m[1]);
      return p ? json(res, p) : json(res, { message: "Payment not found" }, 404);
    }
    if (path === "/v1/orders" && req.method === "POST") {
      const terminal = body?.config?.point?.terminal_id;
      if (body?.type !== "point" || !terminal) return json(res, { message: "invalid order" }, 400);
      if (terminal.includes("OFF")) return json(res, { message: "terminal offline" }, 409);
      const o = { id: `ORD${++state.counter}`, type: "point", status: "at_terminal", external_reference: body.external_reference, transactions: { payments: [{ amount: body.transactions.payments[0].amount, status: "at_terminal" }] }, config: body.config };
      state.orders.set(o.id, o);
      return remember(o);
    }
    if ((m = path.match(/^\/v1\/orders\/(ORD\d+)\/(cancel|refund)$/)) && req.method === "POST") {
      const o = state.orders.get(m[1]);
      if (!o) return json(res, { message: "not found" }, 404);
      if (m[2] === "cancel" && o.status !== "at_terminal" && o.status !== "created") return json(res, { message: "cannot cancel" }, 409);
      if (m[2] === "refund" && o.status !== "processed") return json(res, { message: "cannot refund" }, 409);
      o.status = m[2] === "cancel" ? "canceled" : "refunded";
      return remember(o);
    }
    if ((m = path.match(/^\/v1\/orders\/(ORD\d+)$/))) {
      const o = state.orders.get(m[1]);
      return o ? json(res, o) : json(res, { message: "not found" }, 404);
    }
    if (path === "/terminals/v1/list") {
      return json(res, { data: { terminals: [{ id: "NEWLAND_N950__N950NCB801293324", pos_id: 1, store_id: "1", external_pos_id: "RECEPCION", operating_mode: "PDV" }, { id: "NEWLAND_N950__OFF", pos_id: 2, store_id: "1", external_pos_id: "BOX2", operating_mode: "STANDALONE" }] } });
    }
    return json(res, { message: `ruta no soportada: ${req.method} ${path}` }, 404);
  });
  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}`, state: () => state, close: () => new Promise((d) => server.close(d)) }))
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startFakeMercadoPago({ port: Number(process.argv[2] ?? 4020) }).then((s) => console.log(`Mercado Pago falso en ${s.url}`));
}
