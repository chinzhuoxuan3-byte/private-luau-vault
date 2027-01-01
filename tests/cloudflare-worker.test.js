import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createGateway } from "../cloudflare/worker.js";

const PLACE_ID = "138857780930989";

const sourceBodies = {
  "runtime/loader.lua": "return 'loader'",
  "runtime/anti_httpspy.lua": "return true",
  "runtime/Austerity.lua": "getgenv().SCRIPT_KEY = 'approved'",
};

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function makeBucket(overrides = {}) {
  const entries = Object.entries(sourceBodies).map(([key, body]) => ({
    key,
    bytes: Buffer.byteLength(body),
    sha256: sha256(body),
  }));
  const data = new Map(Object.entries(sourceBodies));
  data.set("runtime/manifest.json", JSON.stringify({ version: 1, files: entries }));
  for (const [key, value] of Object.entries(overrides)) data.set(key, value);

  return {
    async get(key) {
      if (!data.has(key)) return null;
      const bytes = Buffer.from(data.get(key), "utf8");
      return {
        size: bytes.length,
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
      };
    },
  };
}

function makeEnv(options = {}) {
  return {
    VAULT_BUCKET: options.bucket === undefined ? makeBucket() : options.bucket,
    SERVICE_ENABLED: "true",
    ALLOWED_PLACE_ID: PLACE_ID,
    PINNED_SCRIPT_PIN_REQUIRED: "true",
    PINNED_SCRIPT_SHA256: options.pin || sha256(sourceBodies["runtime/Austerity.lua"]),
    ROUTE_LIMITER: { async limit() { return { success: true }; } },
    SCRIPT_LIMITER: { async limit() { return { success: true }; } },
    DECOY_LIMITER: { async limit() { return { success: true }; } },
    ...options.env,
  };
}

function request(path, method = "GET", query = "placeId=" + PLACE_ID) {
  return new Request("https://vault.test" + path + (query ? "?" + query : ""), {
    method,
    headers: { "CF-Connecting-IP": "203.0.113.10" },
  });
}

test("health endpoint reports the R2 binding is present", async () => {
  const handler = createGateway({ env: makeEnv() });
  const response = await handler(request("/healthz"));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "ok");
});

test("all public routes serve the R2 objects and their integrity headers", async () => {
  const handler = createGateway({ env: makeEnv() });
  const routes = [
    ["/v1/loader", sourceBodies["runtime/loader.lua"]],
    ["/v1/guard", sourceBodies["runtime/anti_httpspy.lua"]],
    ["/v1/script", sourceBodies["runtime/Austerity.lua"]],
  ];

  for (const [path, expected] of routes) {
    const response = await handler(request(path));
    assert.equal(response.status, 200, path);
    assert.equal(await response.text(), expected, path);
    assert.equal(response.headers.get("x-resource-sha256"), sha256(expected));
    assert.equal(response.headers.get("x-resource-bytes"), String(Buffer.byteLength(expected)));
    assert.match(response.headers.get("cache-control"), /no-store/);
  }
});

test("PlaceId validation rejects missing, duplicate and incorrect values", async () => {
  const handler = createGateway({ env: makeEnv() });

  for (const query of ["", "placeId=wrong", "placeId=" + PLACE_ID + "&placeId=" + PLACE_ID]) {
    const response = await handler(request("/v1/loader", "GET", query));
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("x-gateway-result"), "decoy");
  }
});

test("the gateway fails closed when R2 content does not match the manifest", async () => {
  const bucket = makeBucket({ "runtime/loader.lua": "return 'tampered'" });
  const handler = createGateway({ env: makeEnv({ bucket }) });
  const response = await handler(request("/v1/loader"));
  assert.equal(response.status, 502);
  assert.equal(response.headers.get("x-gateway-error"), "resource_unavailable");
});

test("the final script must match the configured source pin", async () => {
  const handler = createGateway({ env: makeEnv({ pin: "0".repeat(64) }) });
  const response = await handler(request("/v1/script"));
  assert.equal(response.status, 502);
});

test("the script rate limiter can reject requests", async () => {
  const env = makeEnv({
    env: {
      SCRIPT_LIMITER: { async limit() { return { success: false }; } },
    },
  });
  const handler = createGateway({ env });
  const response = await handler(request("/v1/script"));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "60");
});

test("the .get probe returns the inert decoy response", async () => {
  const handler = createGateway({ env: makeEnv() });
  const response = await handler(request("/v1/.get"));
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("x-gateway-result"), "decoy");
});

test("the gateway fails closed if the R2 binding is missing", async () => {
  const handler = createGateway({ env: makeEnv({ bucket: null }) });
  const health = await handler(request("/healthz"));
  assert.equal(health.status, 503);
  const response = await handler(request("/v1/loader"));
  assert.equal(response.status, 502);
});
