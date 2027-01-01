import { createHash } from "node:crypto";
import { expect, test } from "bun:test";

const KEY = "a".repeat(64);
const HASH = createHash("sha256").update(KEY).digest("hex");
const oldFetch = globalThis.fetch;
const oldEnv = { ...Bun.env };
const sources = {
  "/repos/test-owner/test-vault/contents/loader.lua": "return 'loader'",
  "/repos/test-owner/test-vault/contents/anti_httpspy.lua": "return true",
  "/repos/test-owner/test-vault/contents/vault/Austerity.lua": "return 'payload'",
};

Bun.env.GITHUB_OWNER = "test-owner";
Bun.env.GITHUB_REPO = "test-vault";
Bun.env.GITHUB_REF = "main";
Bun.env.GITHUB_TOKEN = "test-token";
Bun.env.VAULT_LICENSE_HASHES = HASH;
Bun.env.ALLOWED_PLACE_ID = "138857780930989";
Bun.env.SERVICE_ENABLED = "true";

globalThis.fetch = async input => {
  const url = new URL(String(input));
  expect(url.hostname).toBe("api.github.com");
  const body = sources[url.pathname];
  return new Response(body || "missing", { status: body ? 200 : 404 });
};

const { default: gateway } = await import("../railway/gateway.ts?license-test");

test("Bun production gateway requires a license and uses private GitHub API", async () => {
  try {
    const health = await gateway.fetch(new Request("https://gateway.test/healthz"));
    expect(await health.json()).toEqual({ ok: true, version: "5.0.0", enabled: true });

    const denied = await gateway.fetch(new Request("https://gateway.test/v1/script?placeId=138857780930989"));
    expect(await denied.text()).toContain("⢀⣤⠖⠒");

    const loader = await gateway.fetch(new Request("https://gateway.test/v1/loader?placeId=138857780930989"));
    expect(await loader.text()).toBe("return 'loader'");

    const guard = await gateway.fetch(new Request("https://gateway.test/v1/guard", {
      headers: { Authorization: "Bearer " + KEY },
    }));
    expect(await guard.text()).toBe("return true");

    const script = await gateway.fetch(new Request("https://gateway.test/v1/script", {
      headers: { Authorization: "Bearer " + KEY },
    }));
    expect(await script.text()).toBe("return 'payload'");
    expect(script.headers.get("x-resource-sha256")).toMatch(/^[a-f0-9]{64}$/);
  } finally {
    globalThis.fetch = oldFetch;
    for (const key of Object.keys(Bun.env)) delete Bun.env[key];
    Object.assign(Bun.env, oldEnv);
  }
});
