import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createVaultServer } from "../server.js";

const PLACE_ID = "138857780930989";
const KEY = "a".repeat(64);
const HASH = createHash("sha256").update(KEY).digest("hex");

async function withServer(run, overrides = {}) {
  const fetchImpl = async url => {
    const path = new URL(url).pathname;
    assert.equal(new URL(url).hostname, "api.github.com");
    const sources = {
      "/repos/test-owner/test-vault/contents/loader.lua": "return 'loader'",
      "/repos/test-owner/test-vault/contents/anti_httpspy.lua": "return true",
      "/repos/test-owner/test-vault/contents/vault/Austerity.lua": "return 'payload'",
    };
    const body = sources[path];
    return new Response(body || "missing", { status: body ? 200 : 404 });
  };
  const server = createVaultServer({
    env: { GITHUB_OWNER: "test-owner", GITHUB_REPO: "test-vault", GITHUB_REF: "main", GITHUB_TOKEN: "test-token", ALLOWED_PLACE_ID: PLACE_ID, VAULT_LICENSE_HASHES: HASH, SERVICE_ENABLED: "true", ...overrides },
    fetchImpl,
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  try { await run(base); } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); }); }
}

test("health endpoint reports v5", async () => withServer(async base => {
  const response = await fetch(base + "/healthz");
  assert.deepEqual(await response.json(), { ok: true, version: "5.0.0", enabled: true });
}));

test("bootstrap only returns the loader and valid license unlocks guard/script", async () => withServer(async base => {
  const bootstrap = await fetch(base + "/v1/loader?placeId=" + PLACE_ID);
  assert.equal(await bootstrap.text(), "return 'loader'");
  for (const [route, expected] of [["guard", "return true"], ["script", "return 'payload'"]]) {
    const response = await fetch(base + "/v1/" + route, { headers: { Authorization: "Bearer " + KEY } });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), expected);
    assert.match(response.headers.get("x-resource-sha256"), /^[a-f0-9]{64}$/);
    assert.match(response.headers.get("x-resource-bytes"), /^\d+$/);
  }
}));

test("direct requests, forged PlaceId and invalid keys never return protected content", async () => withServer(async base => {
  const attempts = [
    fetch(base + "/v1/script"),
    fetch(base + "/v1/script?placeId=" + PLACE_ID),
    fetch(base + "/v1/script", { headers: { Authorization: "Bearer " + "b".repeat(64) } }),
    fetch(base + "/v1/guard?placeId=" + PLACE_ID, { headers: { Authorization: "Bearer " + KEY } }),
  ];
  for (const attempt of attempts) {
    const response = await attempt;
    assert.equal(response.headers.get("x-resource-sha256"), null);
    assert.match(await response.text(), /⢀⣤⠖⠒/);
  }
}));

test("wrong loader PlaceId, unknown paths and extra parameters return decoys", async () => withServer(async base => {
  for (const path of ["/v1/loader?placeId=1", "/v1/loader?placeId=" + PLACE_ID + "&x=1", "/v1/nope"]) {
    const response = await fetch(base + path);
    assert.match(await response.text(), /⢀⣤⠖⠒/);
  }
}));

test("disabled service and non-GET routes are rejected", async () => {
  await withServer(async base => assert.equal((await fetch(base + "/v1/loader?placeId=" + PLACE_ID)).status, 404), { SERVICE_ENABLED: "false" });
  await withServer(async base => assert.equal((await fetch(base + "/v1/script", { method: "POST" })).status, 404));
});
