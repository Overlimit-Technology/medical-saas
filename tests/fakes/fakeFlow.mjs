// Servidor falso de Flow (flow.cl) para tests (3.5). Verifica la firma «s» igual que Flow y nunca habla con Flow real.
// Rutas: POST /customer/create, POST /customer/register, GET /customer/getRegisterStatus, POST /customer/charge,
// GET /payment/getStatusByFlowOrder. Montos terminados en 1 se rechazan (status 3).
// CLI: node tests/fakes/fakeFlow.mjs [puerto]
import http from "node:http";
import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";

export const FAKE_FLOW = { apiKey: "fake-flow-key", secret: "fake-flow-secret" };

const sign = (params, secret) =>
  createHmac("sha256", secret)
    .update(
      Object.keys(params)
        .filter((k) => k !== "s")
        .sort()
        .map((k) => `${k}${params[k]}`)
        .join("")
    )
    .digest("hex");

export function startFakeFlow({ port = 4030 } = {}) {
  const state = { calls: [], customers: new Map(), tokens: new Map(), orders: new Map(), counter: 0 };
  const json = (res, body, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const params = Object.fromEntries(req.method === "GET" ? url.searchParams : new URLSearchParams(Buffer.concat(chunks).toString("utf8")));
    state.calls.push({ method: req.method, path: url.pathname, params });
    if (params.apiKey !== FAKE_FLOW.apiKey) return json(res, { code: 108, message: "Invalid apiKey" }, 401);
    if (params.s !== sign(params, FAKE_FLOW.secret)) return json(res, { code: 106, message: "Invalid signature" }, 401);
    const p = url.pathname;
    if (p === "/customer/create" && req.method === "POST") {
      const id = `cus_${++state.counter}`;
      state.customers.set(id, { id, name: params.name, email: params.email, externalId: params.externalId, card: null });
      return json(res, { customerId: id, created: new Date().toISOString(), email: params.email, name: params.name, status: "1", externalId: params.externalId });
    }
    if (p === "/customer/register" && req.method === "POST") {
      if (!state.customers.has(params.customerId)) return json(res, { code: 1, message: "Customer not found" }, 400);
      const token = `tok_${++state.counter}`;
      state.tokens.set(token, params.customerId);
      // En Flow real la persona registra la tarjeta en esa página; el falso la deja lista al tiro.
      state.customers.get(params.customerId).card = { type: "Visa", last4: "4242" };
      return json(res, { url: `http://127.0.0.1:${server.address().port}/app/customer/register`, token });
    }
    if (p === "/customer/getRegisterStatus") {
      const id = state.tokens.get(params.token);
      if (!id) return json(res, { status: "2" });
      const c = state.customers.get(id);
      return json(res, { status: "1", customerId: id, creditCardType: c.card.type, last4CardDigits: c.card.last4 });
    }
    if (p === "/customer/charge" && req.method === "POST") {
      const c = state.customers.get(params.customerId);
      if (!c?.card) return json(res, { code: 1, message: "Customer without card" }, 400);
      const amount = Number(params.amount);
      const flowOrder = 7000 + ++state.counter;
      const status = amount % 10 === 1 ? 3 : 2;
      state.orders.set(String(flowOrder), { status, amount, commerceOrder: params.commerceOrder });
      return json(res, { flowOrder, commerceOrder: params.commerceOrder, status, amount, currency: params.currency ?? "CLP" });
    }
    if (p === "/payment/getStatusByFlowOrder") {
      const o = state.orders.get(String(params.flowOrder));
      return o ? json(res, { flowOrder: Number(params.flowOrder), status: o.status, amount: o.amount, commerceOrder: o.commerceOrder }) : json(res, { code: 1, message: "Order not found" }, 400);
    }
    return json(res, { message: `ruta no soportada: ${req.method} ${p}` }, 404);
  });
  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}`, state: () => state, close: () => new Promise((d) => server.close(d)) }))
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startFakeFlow({ port: Number(process.argv[2] ?? 4030) }).then((s) => console.log(`Flow falso en ${s.url}`));
}
