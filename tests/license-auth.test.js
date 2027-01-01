import test from "node:test";
import assert from "node:assert/strict";
import { createVaultServer } from "../server.js";

const PLACE_ID = "138857780930989";
const sources = new Map([
  ["/chinzhuoxuan3-byte/private-luau-vault/main/loader.lua", "return 'loader'"],
  ["/chinzhuoxuan3-byte/private-luau-vault/main/anti_httpspy.lua", "return true"],
  ["/chinzhuoxuan3-byte/private-luau-vault/main/vault/Austerity.lua", "return 'payload'"],
]);

async function withServer(run, overrides = {}) {
  const fetchImpl = async input => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "raw.githubusercontent.com");
    const body = sources.get(url.pathname);
    return new Response(body || "not found", { status: body ? 200 : 404 });
  };

  const server = createVaultServer({
    env: {
      GITHUB_OWNER: "chinzhuoxuan3-byte",
      GITHUB_REPO: "private-luau-vault",
      GITHUB_REF: "main",
      GITHUB_TOKEN: "",
      GITHUB_REQUIRE_TOKEN: "false",
      ALLOWED_PLACE_ID: PLACE_ID,
      SERVICE_ENABLED: "true",
      PINNED_SCRIPT_PIN_REQUIRED: "true",
      PINNED_SCRIPT_SHA256: "36077cf0f296cedf11dba8ffc097e8c4fe7e64f18524f232893209dab0084baa",
      ...overrides,
    },
    fetchImpl,
  });

  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;

  try {
    await run(base);
  } finally {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
  }
}

test("public bootstrap returns the loader without a license", async () => {
  await withServer(async base => {
    const response = await fetch(base + "/v1/loader?placeId=" + PLACE_ID);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "return 'loader'");
    assert.match(response.headers.get("x-resource-sha256"), /^[a-f0-9]{64}$/);
  });
});

test("public users can fetch guard and payload without Authorization", async () => {
  await withServer(async base => {
    const guard = await fetch(base + "/v1/guard?placeId=" + PLACE_ID);
    assert.equal(guard.status, 200);
    assert.equal(await guard.text(), "return true");

    const script = await fetch(base + "/v1/script?placeId=" + PLACE_ID);
    assert.equal(script.status, 200);
    assert.equal(await script.text(), "return 'payload'");
    assert.match(script.headers.get("x-resource-sha256"), /^[a-f0-9]{64}$/);
    assert.equal(script.headers.get("x-resource-bytes"), String("return 'payload'".length));
  });
});

test("a license header is not required and is ignored in public mode", async () => {
  await withServer(async base => {
    const response = await fetch(base + "/v1/script?placeId=" + PLACE_ID, {
      headers: { Authorization: "Bearer not-a-license" },
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "return 'payload'");
  });
});

test("PlaceId mismatch, missing PlaceId and extra query parameters are rejected", async () => {
  await withServer(async base => {
    for (const path of [
      "/v1/script",
      "/v1/script?placeId=1",
      "/v1/script?placeId=" + PLACE_ID + "&extra=1",
      "/v1/loader?placeId=1",
    ]) {
      const response = await fetch(base + path);
      assert.equal(response.status, 404);
      assert.equal(response.headers.get("x-resource-sha256"), null);
      assert.match(await response.text(), /⢀⣤⠖⠒/);
    }
  });
});

test("private GitHub mode fails closed without a server token", async () => {
  await withServer(async base => {
    const response = await fetch(base + "/v1/script?placeId=" + PLACE_ID);
    assert.equal(response.status, 502);
    assert.equal(await response.text(), "Protected resource unavailable.");
  }, { GITHUB_REQUIRE_TOKEN: "true" });
});

test("GitHub token uses the authenticated contents API and never falls back to raw", async () => {
  const server = createVaultServer({
    env: {
      GITHUB_OWNER: "test-owner",
      GITHUB_REPO: "test-vault",
      GITHUB_REF: "main",
      GITHUB_TOKEN: "server-only-token",
      ALLOWED_PLACE_ID: PLACE_ID,
      SERVICE_ENABLED: "true",
      PINNED_SCRIPT_PIN_REQUIRED: "true",
      PINNED_SCRIPT_SHA256: "c124d2eeba2198a1caca0a7be54fde64591ebb7268fe79556d6e462c7eb774e8",
    },
    fetchImpl: async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.hostname, "api.github.com");
      assert.equal(init.headers.Authorization, "Bearer server-only-token");
      assert.equal(init.headers.Accept, "application/vnd.github.raw+json");
      return new Response("return 'private'", { status: 200 });
    },
  });

  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  try {
    const response = await fetch(base + "/v1/script?placeId=" + PLACE_ID);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "return 'private'");
  } finally {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
  }
});

test("unknown routes and non-GET requests do not return source", async () => {
  await withServer(async base => {
    const unknown = await fetch(base + "/v1/private.lua");
    assert.equal(unknown.status, 404);
    assert.equal(unknown.headers.get("x-resource-sha256"), null);

    const post = await fetch(base + "/v1/script?placeId=" + PLACE_ID, { method: "POST" });
    assert.equal(post.status, 404);
  });
});

test("disabled service rejects all protected routes", async () => {
  await withServer(async base => {
    const response = await fetch(base + "/v1/loader?placeId=" + PLACE_ID);
    assert.equal(response.status, 404);
  }, { SERVICE_ENABLED: "false" });
});