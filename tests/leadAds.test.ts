// 2.7 · Lead Ads de Meta: reglas puras, ingreso idempotente con un almacén en memoria y el Graph falso.
// Ejecutar con DATABASE_URL definida (no se conecta a la base).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { consentFromDisclaimers, mapLeadFields, normalizeLeadPhone, parseFieldData, parseFieldMap, sameContact } from "../src/lib/crm/leadAds";
import { parseLeadgen } from "../src/server/chat-meta/metaWebhook";
import { ingestLeadgen, type CreateLeadInput, type LeadAdsStore, type LeadFormConfig } from "../src/server/crm/leadAds/LeadAdsService";
import { processMetaWebhook } from "../src/server/chat-meta/processMetaWebhook";
import { PAGE_SUBSCRIBED_FIELDS } from "../src/server/chat-meta/metaGraph";
import { TRIGGER_LABEL, triggerSchema } from "../src/lib/crm/flows";

type FakeModule = {
  FAKE_PAGES: { A: { id: string } };
  leadgenPayload: (input: { pageId: string; leadgenId: string; formId?: string }) => Record<string, unknown>;
  startFakeGraph: (input: { port: number }) => Promise<{ url: string; appId: string; appSecret: string; state: () => { calls: Array<{ method: string; path: string; query: Record<string, string> }>; config: Record<string, unknown> }; close: () => Promise<void> }>;
};
const loadFake = () => import("./fakes/fakeGraphServer.mjs" as string) as Promise<FakeModule>;
const env = process.env as Record<string, string | undefined>;

test("2.7 · campos de Meta al contacto: nombre, teléfono +56, correo y el resto como nota", () => {
  const fields = parseFieldData([
    { name: "first_name", values: ["Ana"] },
    { name: "last_name", values: ["Pérez"] },
    { name: "phone_number", values: ["9 8765 4321"] },
    { name: "email", values: ["ANA@Example.com"] },
    { name: "comuna", values: ["Ñuñoa"] },
    { name: "", values: ["x"] },
    { bad: true },
  ]);
  const lead = mapLeadFields(fields);
  assert.equal(lead.name, "Ana Pérez");
  assert.equal(lead.phone, "+56987654321");
  assert.equal(lead.email, "ana@example.com");
  assert.deepEqual(lead.notes, [{ label: "Comuna", value: "Ñuñoa" }]);
  // Mapeo de la sede: la pregunta «comuna» no se guarda y «rut» va a nota.
  const mapped = mapLeadFields(parseFieldData([{ name: "comuna", values: ["Ñuñoa"] }, { name: "whatsapp", values: ["+56 9 1111 2222"] }]), { comuna: "ignore", whatsapp: "phone" });
  assert.deepEqual(mapped.notes, []);
  assert.equal(mapped.phone, "+56911112222");
  assert.equal(mapped.name, "Interesado de Meta");
  assert.deepEqual(parseFieldMap({ a: "phone", b: "hack", c: 3 }), { a: "phone" });
});

test("2.7 · mismo contacto por teléfono normalizado o correo; consentimiento por casilla", () => {
  assert.equal(sameContact({ phone: "+56 9 8765 4321" }, { phone: "987654321" }), true);
  assert.equal(sameContact({ phone: "987654321" }, { phone: "987654322" }), false);
  assert.equal(sameContact({ email: "A@x.cl" }, { email: "a@x.cl " }), true);
  assert.equal(sameContact({ email: "" }, { email: "" }), false);
  assert.equal(normalizeLeadPhone("(+56) 9-8765-4321"), "+56987654321");
  assert.equal(consentFromDisclaimers([{ is_checked: "1" }]), true);
  assert.equal(consentFromDisclaimers([{ is_checked: "0" }, {}]), false);
  assert.equal(consentFromDisclaimers(null), false);
});

test("2.7 · webhook leadgen: se lee el cambio de la página y se suscribe el campo", () => {
  const events = parseLeadgen({
    object: "page",
    entry: [{ id: "4000000000000001", changes: [{ field: "leadgen", value: { leadgen_id: "8000000000000001", page_id: "4000000000000001", form_id: "9000000000000001", ad_id: "61", created_time: 1766235600 } }, { field: "feed", value: {} }] }],
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].leadgenId, "8000000000000001");
  assert.equal(events[0].formId, "9000000000000001");
  assert.deepEqual(parseLeadgen({ object: "instagram", entry: [] }), []);
  assert.ok(PAGE_SUBSCRIBED_FIELDS.split(",").includes("leadgen"));
  assert.equal(TRIGGER_LABEL.meta_lead, "Alguien deja sus datos en un anuncio");
  assert.ok(triggerSchema.safeParse({ type: "meta_lead", formId: null }).success);
});

function memoryStore(token: string, existing: Array<{ id: string; phone: string; email: string }> = [], config: LeadFormConfig | null = null) {
  const claimed = new Set<string>();
  const state = {
    created: [] as CreateLeadInput[],
    merged: [] as Array<{ leadId: string; note: string; consent: boolean }>,
    consents: [] as Array<{ leadId: string; accepted: boolean }>,
    emitted: [] as Array<{ leadId: string; formId: string | null; created: boolean }>,
    finished: new Map<string, string>(),
  };
  const store: LeadAdsStore = {
    async pageConnection(pageId) {
      return pageId === "4000000000000001" ? { clinicId: "c1", token } : null;
    },
    async claim(id) {
      if (claimed.has(id)) return false;
      claimed.add(id);
      return true;
    },
    async finish(id, outcome) {
      state.finished.set(id, outcome);
    },
    async formConfig() {
      return config;
    },
    async findContacts() {
      return existing;
    },
    async createLead(input) {
      state.created.push(input);
      return `lead-${state.created.length}`;
    },
    async mergeLead(leadId, input) {
      state.merged.push({ leadId, note: input.note, consent: input.consent });
    },
    async recordConsent(input) {
      state.consents.push({ leadId: input.leadId, accepted: input.accepted });
    },
    async emit(_clinicId, leadId, formId, created) {
      state.emitted.push({ leadId, formId, created });
    },
  };
  return { store, state };
}

test("2.7 · Lead Ads contra el Graph falso: crea, deduplica por teléfono, es idempotente y dispara «Nuevo lead de Meta»", async () => {
  const { FAKE_PAGES, leadgenPayload, startFakeGraph } = await loadFake();
  const fake = await startFakeGraph({ port: 4015 });
  env.META_GRAPH_BASE_URL = fake.url;
  try {
    const { exchangeCodeForToken, listUserPages, listLeadgenForms } = await import("../src/server/chat-meta/metaGraph");
    const user = await exchangeCodeForToken({ appId: fake.appId, appSecret: fake.appSecret, code: `FAKE_PAGE_CODE_ONE_${randomBytes(3).toString("hex")}` });
    const page = (await listUserPages(user.accessToken)).find((p: { id: string }) => p.id === FAKE_PAGES.A.id) as { accessToken: string };

    // Formularios de la página para Ajustes del CRM.
    const forms = await listLeadgenForms(FAKE_PAGES.A.id, page.accessToken);
    assert.equal(forms.length, 1);
    assert.deepEqual(forms[0].questions.map((q) => q.key), ["full_name", "phone_number", "email", "tratamiento_de_interes"]);

    const config: LeadFormConfig = { columnId: "col-evaluacion", ownerUserId: "u-ana", fieldMap: {}, name: "Evaluación gratis", active: true };
    const { store, state } = memoryStore(page.accessToken, [{ id: "lead-viejo", phone: "+56 9 8765 4322", email: "" }], config);
    const run = (payload: Record<string, unknown>) =>
      processMetaWebhook(payload, async () => null, async () => undefined, async () => undefined, async () => ({ comments: 0, replied: 0, failed: 0 }) as never, async () => 0, undefined, (events) =>
        Promise.all(events.map((e) => ingestLeadgen(e, store)))
      );

    // 1) Lead nuevo: se crea en la etapa y con el responsable del formulario, con consentimiento «Lead Ads».
    const first = await run(leadgenPayload({ pageId: FAKE_PAGES.A.id, leadgenId: "8000000000000001" }));
    assert.equal(first.ingested, 1);
    assert.equal(state.created.length, 1);
    const c = state.created[0];
    assert.equal(c.columnId, "col-evaluacion");
    assert.equal(c.ownerUserId, "u-ana");
    assert.equal(c.lead.name, "Camila Rojas");
    assert.equal(c.lead.phone, "+56987654321");
    assert.equal(c.lead.email, "camila.rojas@example.com");
    assert.equal(c.meta.metaCampaignId, "6300000000000001");
    assert.equal(c.meta.metaAdsetId, "6200000000000001");
    assert.match(c.note, /Tratamiento de interes: Ortodoncia/);
    assert.equal(c.consent, true);
    assert.deepEqual(state.consents[0], { leadId: "lead-1", accepted: true });
    assert.deepEqual(state.emitted[0], { leadId: "lead-1", formId: "9000000000000001", created: true });

    // 2) El mismo aviso repetido por Meta no duplica nada.
    const again = await run(leadgenPayload({ pageId: FAKE_PAGES.A.id, leadgenId: "8000000000000001" }));
    assert.equal(again.duplicates, 1);
    assert.equal(state.created.length, 1);

    // 3) Mismo teléfono que un contacto existente (escrito distinto): se une y queda nota; sin consentimiento.
    const merged = await run(leadgenPayload({ pageId: FAKE_PAGES.A.id, leadgenId: "8000000000000002" }));
    assert.equal(merged.ingested, 1);
    assert.equal(state.created.length, 1);
    assert.equal(state.merged[0].leadId, "lead-viejo");
    assert.match(state.merged[0].note, /Se unió a este contacto/);
    assert.equal(state.merged[0].consent, false);
    assert.deepEqual(state.emitted[1], { leadId: "lead-viejo", formId: "9000000000000001", created: false });

    // 4) Página de otra sede o sin conectar: se ignora.
    const other = await run(leadgenPayload({ pageId: "4000000000000099", leadgenId: "8000000000000003" }));
    assert.equal(other.ignored, 1);

    // El lead se pidió con el token de la página y los campos necesarios.
    const leadCall = fake.state().calls.find((x) => x.path === "8000000000000001");
    assert.ok(leadCall?.query.fields?.includes("field_data"));

    // 5) Sin el permiso leads_retrieval: el intento queda como fallido para reintentar.
    fake.state().config.failLeadsPermission = true;
    const { store: s2, state: st2 } = memoryStore(page.accessToken);
    const failed = await ingestLeadgen({ pageId: FAKE_PAGES.A.id, leadgenId: "8000000000000001", formId: null, adId: null, adgroupId: null, createdTime: null }, s2);
    assert.equal(failed.outcome, "failed");
    assert.match(String(failed.error), /leads_retrieval/);
    assert.equal(st2.finished.get("8000000000000001"), "failed");
  } finally {
    delete env.META_GRAPH_BASE_URL;
    await fake.close();
  }
});

test("2.7 · formulario desactivado en Ajustes: el lead no entra", async () => {
  const { store, state } = memoryStore("tok", [], { columnId: null, ownerUserId: null, fieldMap: {}, name: "Viejo", active: false });
  const out = await ingestLeadgen({ pageId: "4000000000000001", leadgenId: "8000000000000077", formId: "9", adId: null, adgroupId: null, createdTime: null }, store, async () => ({ id: "8000000000000077", form_id: "9", field_data: [] }));
  assert.equal(out.outcome, "ignored");
  assert.equal(state.created.length, 0);
});
