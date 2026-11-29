import assert from "node:assert/strict";
import test from "node:test";
import { canSyncGoogleReviews, countGoogleReviews } from "../src/server/crm/googleReviews";

test("Google: solo la sede configurada puede consultar y el mes se calcula en Chile", async (t) => {
  const previous = {
    GOOGLE_BUSINESS_CLIENT_ID: process.env.GOOGLE_BUSINESS_CLIENT_ID,
    GOOGLE_BUSINESS_CLIENT_SECRET: process.env.GOOGLE_BUSINESS_CLIENT_SECRET,
    GOOGLE_BUSINESS_LOCATIONS: process.env.GOOGLE_BUSINESS_LOCATIONS,
  };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.GOOGLE_BUSINESS_CLIENT_ID = "test-client";
  process.env.GOOGLE_BUSINESS_CLIENT_SECRET = "test-secret";
  process.env.GOOGLE_BUSINESS_LOCATIONS = JSON.stringify({ centro: { accountId: "123", locationId: "456", refreshToken: "test-token" } });
  assert.equal(canSyncGoogleReviews("centro"), true);
  assert.equal(canSyncGoogleReviews("otra"), false);
  assert.equal(canSyncGoogleReviews("constructor"), false);
  await assert.rejects(countGoogleReviews("otra", "2026-11"), /no está configurado/);

  const fetchMock = t.mock.method(globalThis, "fetch", async (input: URL | string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "token-de-prueba" });
    assert.equal(url.pathname, "/v4/accounts/123/locations/456/reviews");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer token-de-prueba");
    assert.equal(url.searchParams.get("fields"), "reviews(reviewId,createTime),nextPageToken");
    if (url.searchParams.has("pageToken")) {
      return Response.json({ reviews: [{ reviewId: "nueva", createTime: "2026-11-05T10:00:00Z" }] });
    }
    return Response.json({
      reviews: [
        { reviewId: "antigua", createTime: "2026-11-01T01:00:00Z" },
        { reviewId: "nueva", createTime: "2026-11-05T10:00:00Z" },
      ],
      nextPageToken: "segunda",
    });
  });
  assert.equal(await countGoogleReviews("centro", "2026-11"), 1);
  assert.equal(fetchMock.mock.callCount(), 3);
});
