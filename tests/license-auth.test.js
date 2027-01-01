import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createVaultServer } from "../server.js";

const license = randomBytes(32).toString("hex");
const licenseHash = createHash("sha256").update(license, "utf8").digest("hex");
const placeId = "138857780930989";
const files = new Map([
  ["/repos/chinzhuoxuan3-byte/private-luau-vault/contents/loader.lua", "BOOTSTRAP_LOADER"],
  ["/repos/chinzhuoxuan3-byte/private-luau-vault/contents/anti_httpspy.lua", "return true"],
  ["/repos/chinzhuoxuan3-byte/private-luau-vault/contents/vault/Austerity.lua", "return 'PROTECTED_PAYLOAD'"],
]);

const fetchImpl = async input => {
  const url = new URL(input);
  const body = files.get(url.pathname);
  if (!body) return new Response("not found", { status: 404 });
  return new Response(body, { status: 200 });
};

async function withServer(run) {
  const server = createVaultServer({
    env: {
      GITHUB_OWNER: "chinzhuoxuan3-byte",
      GITHUB_REPO: "private-luau-vault",
      GITHUB_REF: "main",
      GITHUB_TOKEN: "test-token",
      ALLOWED_PLACE_ID: placeId,
      VAULT_LICENSE_HASHES: licenseHash,
      SERVICE_ENABLED: "true",
    },
    fetchImpl,
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const base = "http://127.0.0.1:" + address.port;
  try { await run(base); } finally {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
  }
}

test("bootstrap route only returns the loader", async () => {
  await withServer(async base => {
    const response = await fetch(base + "/v1/loader?placeId=" + placeId);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "BOOTSTRAP_LOADER");
  });
});

test("direct GET is rejected without a license", async () => {
  await withServer(async base => {
    const response = await fetch(base + "/v1/script");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-resource-sha256"), null);
    assert.notEqual(await response.text(), "return 'PROTECTED_PAYLOAD'");
  });
});

test("spoofing the allowed PlaceId does not authorize source delivery", async () => {
  await withServer(async base => {
    const response = await fetch(base + "/v1/script?placeId=" + placeId);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-resource-sha256"), null);
    assert.notEqual(await response.text(), "return 'PROTECTED_PAYLOAD'");
  });
});

test("incorrect license is rejected", async () => {
  await withServer(async base => {
    const wrong = randomBytes(32).toString("hex");
    const response = await fetch(base + "/v1/script", {
      headers: { Authorization: "Bearer " + wrong },
    });
    assert.equal(response.headers.get("x-resource-sha256"), null);
    assert.notEqual(await response.text(), "return 'PROTECTED_PAYLOAD'");
  });
});

test("valid license can access protected guard and script", async () => {
  await withServer(async base => {
    const guard = await fetch(base + "/v1/guard", {
      headers: { Authorization: "Bearer " + license },
    });
    assert.equal(guard.status, 200);
    assert.equal(await guard.text(), "return true");

    const script = await fetch(base + "/v1/script", {
      headers: { Authorization: "Bearer " + license },
    });
    assert.equal(script.status, 200);
    assert.equal(await script.text(), "return 'PROTECTED_PAYLOAD'");
    assert.ok(script.headers.get("x-resource-sha256"));
  });
});
