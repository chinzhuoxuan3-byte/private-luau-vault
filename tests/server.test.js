import test from "node:test";
import assert from "node:assert/strict";
import { createVaultServer } from "../server.js";

const PLACE_ID = "138857780930989";
const sources = new Map([
  ["/chinzhuoxuan3-byte/private-luau-vault/main/loader.lua", "return 'loader'"],
  ["/chinzhuoxuan3-byte/private-luau-vault/main/anti_httpspy.lua", "return true"],
  ["/chinzhuoxuan3-byte/private-luau-vault/main/vault/Austerity.lua", "return 'payload'"],
]);

async function withServer(run, overrides = {}, options = {}) {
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
    ...options,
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

test("unknown routes, .get probes and non-GET requests only receive the ASCII decoy", async () => {
  await withServer(async base => {
    const unknown = await fetch(base + "/v1/private.lua");
    assert.equal(unknown.status, 404);
    assert.equal(unknown.headers.get("x-resource-sha256"), null);
    const unknownBody = await unknown.text();
    assert.match(unknownBody, /^⠀⠀⠀⠀⠀⢀⣤⠖⠒/);
    assert.equal(unknownBody.split("\n").length, 13);

    const getProbe = await fetch(base + "/v1/.GET?placeId=" + PLACE_ID);
    assert.equal(getProbe.status, 404);
    assert.equal(getProbe.headers.get("x-gateway-result"), "decoy");
    assert.ok(getProbe.headers.get("x-request-id"));
    const probeBody = await getProbe.text();
    assert.equal(probeBody, unknownBody);

    const post = await fetch(base + "/v1/script?placeId=" + PLACE_ID, { method: "POST" });
    assert.equal(post.status, 404);
    assert.match(await post.text(), /^⠀⠀⠀⠀⠀⢀⣤⠖⠒/);
  });
});

test("decoy audit records contain a safe event reference but no raw client address or user agent", async () => {
  const warnings = [];
  await withServer(async base => {
    const response = await fetch(base + "/v1/.get?placeId=" + PLACE_ID, {
      headers: {
        "x-forwarded-for": "198.51.100.25",
        "user-agent": "Delta Executor/1.0",
      },
    });
    assert.match(await response.text(), /^⠀⠀⠀⠀⠀⢀⣤⠖⠒/);
    assert.equal(response.headers.get("x-gateway-result"), "decoy");
    assert.equal(warnings.length, 1);
    const record = JSON.parse(warnings[0]);
    assert.equal(record.event, "decoy_request");
    assert.equal(record.reason, "get_probe");
    assert.equal(record.userAgentClass, "executor_like");
    assert.equal(record.placeIdMatches, true);
    assert.equal(record.eventId, response.headers.get("x-request-id"));
    assert.equal(JSON.stringify(record).includes("198.51.100.25"), false);
    assert.equal(JSON.stringify(record).includes("Delta Executor"), false);
  }, {}, { logger: { warn: value => warnings.push(value), log() {}, error() {} } });
});


test("upstream HTML and malformed content are never served as protected Lua", async () => {
  const payloads = [
    new Response("<!doctype html><html><body>Upstream error</body></html>", {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8" },
    }),
    new Response(String.fromCharCode(0xFEFF) + "<html><body>Upstream error</body></html>", {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8" },
    }),
    new Response("return " + String.fromCharCode(0), {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8" },
    }),
  ];

  await withServer(async base => {
    for (const path of ["/v1/loader", "/v1/guard", "/v1/script"]) {
      const response = await fetch(base + path + "?placeId=" + PLACE_ID);
      assert.equal(response.status, 502);
      assert.equal(await response.text(), "Protected resource unavailable.");
    }
  }, {}, {
    fetchImpl: async () => payloads.shift(),
    logger: { error() {}, warn() {}, log() {} },
  });
});

test("script rate limiting uses X-Real-IP and ignores spoofed forwarding headers", async () => {
  await withServer(async base => {
    let lastResponse;

    for (let i = 0; i < 45; i++) {
      lastResponse = await fetch(base + "/v1/script?placeId=" + PLACE_ID, {
        headers: {
          "X-Real-IP": "198.51.100.42",
          "X-Forwarded-For": "203.0.113." + ((i % 200) + 1),
          "CF-Connecting-IP": "192.0.2." + ((i % 200) + 1),
        },
      });
      assert.equal(lastResponse.status, 200);
    }

    lastResponse = await fetch(base + "/v1/script?placeId=" + PLACE_ID, {
      headers: {
        "X-Real-IP": "198.51.100.42",
        "X-Forwarded-For": "203.0.113.250",
        "CF-Connecting-IP": "192.0.2.250",
      },
    });

    assert.equal(lastResponse.status, 429);
    assert.equal(lastResponse.headers.get("x-ratelimit-limit"), "45");
    assert.equal(lastResponse.headers.get("retry-after"), "60");

    const otherAddress = await fetch(base + "/v1/script?placeId=" + PLACE_ID, {
      headers: { "X-Real-IP": "198.51.100.43" },
    });
    assert.equal(otherAddress.status, 200);
  });
});

test("compressed upstream Content-Length is not compared with decoded source bytes", async () => {
  await withServer(async base => {
    const response = await fetch(base + "/v1/script?placeId=" + PLACE_ID);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "return 'payload'");
  }, {}, {
    fetchImpl: async input => {
      const url = new URL(String(input));
      const body = sources.get(url.pathname);
      return new Response(body || "not found", {
        status: body ? 200 : 404,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "content-encoding": "gzip",
          "content-length": String(Math.max(1, (body || "").length - 3)),
        },
      });
    },
  });
});

test("a changed final script is rejected when its pinned digest does not match", async () => {
  await withServer(async base => {
    const response = await fetch(base + "/v1/script?placeId=" + PLACE_ID);
    assert.equal(response.status, 502);
    assert.equal(await response.text(), "Protected resource unavailable.");
  }, {
    PINNED_SCRIPT_SHA256: "0000000000000000000000000000000000000000000000000000000000000000",
  });
});

test("private storage mode fails closed instead of falling back to public GitHub", async () => {
  await withServer(async base => {
    const response = await fetch(base + "/v1/script?placeId=" + PLACE_ID);
    assert.equal(response.status, 502);
    assert.equal(await response.text(), "Protected resource unavailable.");
  }, { PRIVATE_STORAGE_REQUIRED: "true" });
});

test("disabled service rejects all protected routes", async () => {
  await withServer(async base => {
    const response = await fetch(base + "/v1/loader?placeId=" + PLACE_ID);
    assert.equal(response.status, 404);
  }, { SERVICE_ENABLED: "false" });
});