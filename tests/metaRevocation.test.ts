// 2.1 (a): una conexión de Meta cortada desde Meta queda desconectada y se avisa a administración.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isRevokedTokenError, revocationReasonForEvent } from "../src/lib/meta/revocation";
import { processMetaWebhook } from "../src/server/chat-meta/processMetaWebhook";
import { MetaGraphError } from "../src/server/chat-meta/metaGraph";

const accountUpdate = (event: string, wabaId = "102290129340398") => ({
  object: "whatsapp_business_account",
  entry: [{ id: wabaId, time: 1766200000, changes: [{ field: "account_update", value: { event } }] }],
});

const noRoute = async () => null;
const noop = async () => {};
const noAutoReply = async () => {};
const noComments = async () => ({ comments: 0, replied: 0, skipped: 0, failed: 0 }) as never;

test("los eventos que cortan el acceso tienen motivo; los informativos no", () => {
  assert.match(revocationReasonForEvent("PARTNER_REMOVED")!, /quitó a Zensya/);
  assert.match(revocationReasonForEvent("account_deleted")!, /se eliminó/);
  assert.ok(revocationReasonForEvent("DISABLED_UPDATE"));
  assert.equal(revocationReasonForEvent("VERIFIED_ACCOUNT"), null);
  assert.equal(revocationReasonForEvent(""), null);
});

test("el error 190 de Graph significa token revocado; un límite de envío no", () => {
  assert.equal(isRevokedTokenError(new MetaGraphError("token", 190, 460, 401)), true);
  assert.equal(isRevokedTokenError(new MetaGraphError("límite", 4, null, 400)), false);
  assert.equal(isRevokedTokenError(null), false);
});

test("webhook account_update PARTNER_REMOVED desconecta la cuenta de esa WABA", async () => {
  const calls: Array<[string, string]> = [];
  const revoke = async (wabaId: string, reason: string) => {
    calls.push([wabaId, reason]);
    return 1;
  };
  const result = await processMetaWebhook(accountUpdate("PARTNER_REMOVED"), noRoute, noop, noAutoReply, noComments, revoke);
  assert.equal(result.failed, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "102290129340398");
  assert.match(calls[0][1], /socio/);
});

test("webhook account_update informativo no desconecta nada", async () => {
  let called = 0;
  await processMetaWebhook(accountUpdate("VERIFIED_ACCOUNT"), noRoute, noop, noAutoReply, noComments, async () => ++called);
  assert.equal(called, 0);
});

test("si marcar la desconexión falla, el webhook lo cuenta como fallo para que Meta reintente", async () => {
  const result = await processMetaWebhook(accountUpdate("ACCOUNT_DELETED"), noRoute, noop, noAutoReply, noComments, async () => {
    throw new Error("sin base");
  });
  assert.equal(result.failed, 1);
});
