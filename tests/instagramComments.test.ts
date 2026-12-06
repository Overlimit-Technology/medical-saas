import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanForMatch, matchKeyword, parseKeywordInput, parseCommentRepliesConfig, pickCampaign, pickPublicReply, renderTemplate } from "../src/lib/chat/commentReplies";
import { parseInstagramComments, processInstagramComments, type CommentDeps } from "../src/server/chat-meta/instagramComments";

const base = {
  id: "c1",
  name: "Agenda",
  enabled: true,
  mediaIds: [] as string[],
  keywords: ["hora"],
  wholeWord: true,
  dmText: "Hola {usuario}, agenda aquí: https://zensya.cl/r/demo",
  publicReplies: [] as string[],
};

test("palabra clave: tildes, mayúsculas y emojis", () => {
  assert.equal(cleanForMatch("¡PRECÍO!! 😍"), "precio");
  assert.equal(matchKeyword("Quiero HORA 🙏", ["hora"], true), "hora");
  assert.equal(matchKeyword("Precío por favor", ["precio"], true), "precio");
});

test("palabra completa vs parcial", () => {
  assert.equal(matchKeyword("información", ["info"], true), null);
  assert.equal(matchKeyword("información", ["info"], false), "info");
  assert.equal(matchKeyword("ahora no", ["hora"], true), null);
});

test("gana la campaña de la publicación sobre la general", () => {
  const config = {
    enabled: true,
    hourlyLimit: 100,
    campaigns: [
      { ...base, id: "general" },
      { ...base, id: "reel", mediaIds: ["555"] },
    ],
  };
  assert.equal(pickCampaign("hora", ["555"], config)?.campaign.id, "reel");
  assert.equal(pickCampaign("hora", ["999"], config)?.campaign.id, "general");
  assert.equal(pickCampaign("hora", ["555"], { ...config, enabled: false }), null);
});

test("anuncio: coincide con la publicación original", () => {
  const config = { enabled: true, hourlyLimit: 100, campaigns: [{ ...base, mediaIds: ["111"] }] };
  assert.ok(pickCampaign("hora", ["999", "111"], config));
});

test("plantilla y respuesta pública estable", () => {
  assert.equal(renderTemplate("Hola {usuario}!", "ana"), "Hola @ana!");
  assert.equal(renderTemplate("Hola {usuario}!", null), "Hola!");
  const a = pickPublicReply(["uno", "dos", "tres"], "178900");
  assert.equal(a, pickPublicReply(["uno", "dos", "tres"], "178900"));
  assert.equal(pickPublicReply([], "1"), null);
});

test("configuración mal formada no responde nada", () => {
  assert.deepEqual(parseCommentRepliesConfig(null).campaigns, []);
  assert.equal(parseCommentRepliesConfig({ enabled: true, hourlyLimit: 99999, campaigns: [] }).hourlyLimit, 750);
  assert.deepEqual(parseCommentRepliesConfig({ campaigns: [{ ...base, mediaIds: ["abc", "12"] }] }).campaigns[0].mediaIds, ["12"]);
});

function payload(from = "200", text = "HORA por favor") {
  return {
    object: "instagram",
    entry: [
      {
        id: "100",
        time: 1,
        changes: [{ field: "comments", value: { id: "900", text, from: { id: from, username: "ana" }, media: { id: "555" } } }],
      },
    ],
  };
}

test("parser: ignora comentarios de la propia cuenta", () => {
  assert.equal(parseInstagramComments(payload()).length, 1);
  assert.equal(parseInstagramComments(payload("100")).length, 0);
  assert.equal(parseInstagramComments({ object: "page", entry: [] }).length, 0);
});

function fakeDeps(over: Partial<CommentDeps> = {}) {
  const claimed = new Set<string>();
  const finished: Array<{ status: string; error: string | null }> = [];
  const sent: string[] = [];
  const deps: CommentDeps = {
    resolveRoute: async () => ({ connectionId: "conn", clinicId: "clinic", channel: "INSTAGRAM", phoneNumberId: null }),
    loadConfig: async () => ({ enabled: true, hourlyLimit: 10, campaigns: [{ ...base, publicReplies: ["Te escribimos 💬"] }] }),
    claim: async (row) => (claimed.has(row.commentId) ? null : (claimed.add(row.commentId), `row-${row.commentId}`)),
    finish: async (_id, d) => void finished.push(d),
    sentLastHour: async () => 0,
    loadToken: async () => ({ ok: true, token: "t" }),
    sendPrivate: async (i) => (sent.push(`dm:${i.text}`), "mid"),
    sendPublic: async (i) => (sent.push(`pub:${i.text}`), "cid"),
    ...over,
  };
  return { deps, finished, sent };
}

test("responde por DM y en público, y no repite si Meta reintenta", async () => {
  const { deps, finished, sent } = fakeDeps();
  const first = await processInstagramComments(payload(), deps);
  assert.equal(first.sent, 1);
  assert.deepEqual(sent, ["dm:Hola @ana, agenda aquí: https://zensya.cl/r/demo", "pub:Te escribimos 💬"]);
  const retry = await processInstagramComments(payload(), deps);
  assert.equal(retry.sent, 0);
  assert.equal(retry.skipped, 1);
  assert.equal(finished.length, 1);
});

test("respeta el tope por hora", async () => {
  const { deps, finished, sent } = fakeDeps({ sentLastHour: async () => 10 });
  await processInstagramComments(payload(), deps);
  assert.equal(sent.length, 0);
  assert.equal(finished[0].status, "SKIPPED_LIMIT");
});

test("si falla el DM pero sale el público queda PARCIAL con el motivo", async () => {
  const { deps, finished } = fakeDeps({
    sendPrivate: async () => {
      throw new Error("Pasaron más de 7 días");
    },
  });
  const r = await processInstagramComments(payload(), deps);
  assert.equal(r.sent, 1);
  assert.equal(finished[0].status, "PARTIAL");
  assert.match(finished[0].error ?? "", /7 días/);
});

test("sin coincidencia no guarda nada", async () => {
  const { deps, finished } = fakeDeps();
  const r = await processInstagramComments(payload("200", "qué lindo"), deps);
  assert.equal(r.matched, 0);
  assert.equal(finished.length, 0);
});

test("cuenta no conectada a ninguna sede se ignora", async () => {
  const { deps, sent } = fakeDeps({ resolveRoute: async () => null });
  await processInstagramComments(payload(), deps);
  assert.equal(sent.length, 0);
});

test("una campaña de hora reconoce solicitudes escritas desde un celular", () => {
  const comments = [
    "HOOORAAA!!! 🙌", "kiero una ora", "hay horitas pa mañana?", "me dan una hroa",
    "ola nesesito una sita", "qiero agndar", "cómo ajendooo?", "puedo agednar?",
    "me gustaría reserbar", "me darían un turno?", "tienen cupos", "hay disponibilidad",
    "me pueden atender el viernes?", "kieroagendar", "quierounaora", "tienenhorasdisponibles",
    "quiero unahora", "agendarme porfa", "A qué hora abren y cómo puedo agendar?",
    "no sé cómo agendar", "quiero una hr", "Quiero una consulta", "qué hora es? pero quiero agendar",
    "me interesaría una evaluación", "tienen para mañana", "cuándo tienen un espacio?", "necesitounahra",
    "me pueden dar una hora", "para reservar...", "HORA AGENDAR", "pido.cita porfa",
  ];
  for (const text of comments) assert.equal(matchKeyword(text, ["hora"], true), "hora", text);
  assert.equal(matchKeyword("kiero una ora", ["agendar"], true), "agendar");
});

test("saludos, horarios, rechazos y palabras parecidas no disparan una reserva", () => {
  const comments = [
    "hola", "holaaaa", "ola!", "ahora no", "mejora mucho", "qué hora es?", "a q hora cierran?",
    "cuánto dura una hora", "hace dos horas", "hola a qué hora abren", "no quiero agendar",
    "no kiero una hroa", "necesito cancelar mi cita", "ya tengo mi hora", "ya agendé",
    "reserva natural", "cita textual", "agenda cultural", "me encanta esa mejora", "bien gracias",
    "preserva la naturaleza", "cuántas horas dura la sesión", "no quiero que me agenden", "no me den hora",
    "hora de colación", "a qué hora hay que llegar", "esa es mi agenda de papel", "turnos de noche",
    "quiero una ola", "la autora del libro", "no quieroagendar", "quiero cambiar mi hora",
  ];
  for (const text of comments) assert.equal(matchKeyword(text, ["hora", "agendar"], true), null, text);
  assert.equal(matchKeyword("ahora", ["hora"], false), null);
  assert.equal(matchKeyword("no quiero agendar, solo precio", ["hora", "precio"], true), "precio");
});

test("mantiene el término explícito, las frases propias y las reglas de otras campañas", () => {
  assert.equal(matchKeyword("¿Cómo agendar?", ["hora", "agendar"], true), "agendar");
  assert.equal(matchKeyword("quiero un turno", ["precio", "primera visita"], true), null);
  assert.equal(matchKeyword("QUIERO mi primera VISITA", ["primera visita"], true), "primera visita");
  assert.equal(matchKeyword("hora", ["primera visita"], true), null);
  assert.equal(matchKeyword("más información", ["info"], true), null);
  assert.equal(matchKeyword("más información", ["info"], false), "info");
});

test("admite listas sin comas y conserva las frases configuradas", () => {
  assert.deepEqual(parseKeywordInput(" Hora   agendar  "), ["Hora", "agendar"]);
  assert.deepEqual(parseKeywordInput("primera visita, precio; reserva\nbono dental"), ["primera visita", "precio", "reserva", "bono dental"]);
  assert.deepEqual(parseKeywordInput("valor hora agendar"), ["valor", "hora", "agendar"]);
  assert.deepEqual(parseKeywordInput("agendar hora"), ["agendar hora"]);
  assert.deepEqual(parseKeywordInput("  informe mensual  "), ["informe mensual"]);
  assert.deepEqual(parseCommentRepliesConfig({campaigns:[{ ...base, keywords:["primera visita"] }]}).campaigns[0].keywords, ["primera visita"]);
});

test("el webhook usa la misma regla para el DM y registra la clave configurada", async () => {
  const { deps, sent } = fakeDeps();
  const matched: string[] = [];
  const claim = deps.claim;
  deps.claim = async (row) => { matched.push(row.matchedKeyword); return claim(row); };
  assert.equal((await processInstagramComments(payload("200", "hola"), deps)).matched, 0);
  assert.equal((await processInstagramComments(payload("200", "kiero una ora"), deps)).sent, 1);
  assert.deepEqual(matched, ["hora"]);
  assert.equal(sent.length, 2);
});

test("una clave explícita gana a una inferida dentro del mismo alcance", () => {
  const hora = { ...base, id: "hora", keywords: ["hora"] };
  const cita = { ...base, id: "cita", keywords: ["cita"] };
  const config = { enabled: true, hourlyLimit: 10, campaigns: [hora, cita] };
  assert.equal(pickCampaign("necesito una cita", ["10"], config)?.campaign.id, "cita");
  assert.equal(pickCampaign("agndaar", ["10"], config)?.campaign.id, "hora");
  const scoped = { ...config, campaigns: [{ ...hora, mediaIds: ["10"] }, cita] };
  assert.equal(pickCampaign("necesito una cita", ["10"], scoped)?.campaign.id, "hora");
});
