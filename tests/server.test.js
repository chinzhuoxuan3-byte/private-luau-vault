import test from "node:test";
import assert from "node:assert/strict";
import { createVaultServer } from "../server.js";

const PLACE_ID = "138857780930989";

function sourceFetcher() {
  return async url => {
    const parsed = new URL(url);
    assert.equal(parsed.hostname, "raw.githubusercontent.com");
    const segments = parsed.pathname.split("/");
    const file = segments.slice(4).join("/");
    const files = {
      "loader.lua": "return 'loader'",
      "anti_httpspy.lua": "return true",
      "vault/Austerity.lua": "return 'payload'",
    };
    const body = files[file];
    return new Response(body || "missing", {
      status: body ? 200 : 404,
      headers: { "content-length": String(body ? Buffer.byteLength(body) : 7) },
    });
  };
}

async function startServer(overrides = {}) {
  const server = createVaultServer({
    env: {
      PORT: "0",
      ALLOWED_PLACE_ID: PLACE_ID,
      GITHUB_OWNER: "test-owner",
      GITHUB_REPO: "test-vault",
      GITHUB_REF: "main",
      SERVICE_ENABLED: "true",
      ...overrides,
    },
    fetchImpl: sourceFetcher(),
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  return {
    base: "http://127.0.0.1:" + address.port,
    close: async () => new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections?.();
    }),
  };
}

test("health endpoint reports gateway version", async () => {
  const app = await startServer();
  try {
    const response = await fetch(app.base + "/healthz");
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.version, "4.4.0");
  } finally {
    await app.close();
  }
});

test("allowlisted routes return mapped sources and hash headers", async () => {
  const app = await startServer();
  try {
    const expected = {
      loader: "return 'loader'",
      guard: "return true",
      script: "return 'payload'",
    };
    for (const [route, source] of Object.entries(expected)) {
      const response = await fetch(app.base + "/v1/" + route + "?placeId=" + PLACE_ID);
      assert.equal(response.status, 200, route);
      assert.equal(await response.text(), source);
      assert.match(response.headers.get("x-resource-sha256"), /^[a-f0-9]{64}$/);
      assert.match(response.headers.get("etag"), /^"[a-f0-9]{64}"$/);
      assert.match(response.headers.get("cache-control"), /no-store/);
    }
  } finally {
    await app.close();
  }
});

test("wrong PlaceId, extra parameters and unknown GET paths return Troll Face", async () => {
  const app = await startServer();
  try {
    const urls = [
      app.base + "/v1/script?placeId=1",
      app.base + "/v1/script?placeId=" + PLACE_ID + "&x=1",
      app.base + "/v1/other?placeId=" + PLACE_ID,
      app.base + "/.get",
      app.base + "/get",
    ];
    for (const url of urls) {
      const response = await fetch(url);
      assert.equal(response.status, 200);
      assert.ok(response.headers.get("content-type").includes("text/plain"));
      assert.match(await response.text(), /⢀⣤⠖⠒/);
    }
  } finally {
    await app.close();
  }
});


test("resource over-rate returns the configured ASCII decoy", async () => {
  const app = await startServer();
  try {
    let last;
    for (let i = 0; i < 91; i++) {
      last = await fetch(app.base + "/v1/loader?placeId=" + PLACE_ID);
    }
    assert.equal(last.status, 200);
    assert.ok(last.headers.get("content-type").includes("text/plain"));
    assert.match(await last.text(), /⢀⣤⠖⠒/);
  } finally {
    await app.close();
  }
});

test("disabled gateway and non-GET resource requests are rejected", async () => {
  const disabled = await startServer({ SERVICE_ENABLED: "false" });
  try {
    assert.equal((await fetch(disabled.base + "/v1/loader?placeId=" + PLACE_ID)).status, 404);
  } finally {
    await disabled.close();
  }

  const app = await startServer();
  try {
    const response = await fetch(app.base + "/v1/script?placeId=" + PLACE_ID, { method: "POST" });
    assert.equal(response.status, 404);
  } finally {
    await app.close();
  }
});
