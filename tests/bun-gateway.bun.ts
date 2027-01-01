import { expect, test } from "bun:test";

const PLACE_ID = "138857780930989";
const oldFetch = globalThis.fetch;
const oldEnv = { ...Bun.env };
const sources = {
  "/chinzhuoxuan3-byte/private-luau-vault/main/loader.lua": "return 'loader'",
  "/chinzhuoxuan3-byte/private-luau-vault/main/anti_httpspy.lua": "return true",
  "/chinzhuoxuan3-byte/private-luau-vault/main/vault/Austerity.lua": "return 'payload'",
};

Bun.env.GITHUB_OWNER = "chinzhuoxuan3-byte";
Bun.env.GITHUB_REPO = "private-luau-vault";
Bun.env.GITHUB_REF = "main";
Bun.env.GITHUB_TOKEN = "";
Bun.env.GITHUB_REQUIRE_TOKEN = "false";
Bun.env.ALLOWED_PLACE_ID = PLACE_ID;
Bun.env.SERVICE_ENABLED = "true";
Bun.env.SCRIPT_RATE_LIMIT = "45";
Bun.env.PINNED_SCRIPT_PIN_REQUIRED = "true";
Bun.env.PINNED_SCRIPT_SHA256 = "36077cf0f296cedf11dba8ffc097e8c4fe7e64f18524f232893209dab0084baa";

globalThis.fetch = async input => {
  const url = new URL(String(input));
  expect(url.hostname).toBe("raw.githubusercontent.com");
  const body = sources[url.pathname];
  return new Response(body || "missing", { status: body ? 200 : 404 });
};

const { default: gateway } = await import("../railway/gateway.ts?public-test");

test("Bun production adapter serves public routes without a license", async () => {
  try {
    const health = await gateway.fetch(new Request("https://gateway.test/healthz"));
    expect(await health.text()).toBe("ok");

    for (const [route, expected] of [
      ["loader", "return 'loader'"],
      ["guard", "return true"],
      ["script", "return 'payload'"],
    ]) {
      const response = await gateway.fetch(new Request(
        "https://gateway.test/v1/" + route + "?placeId=" + PLACE_ID
      ));
      expect(response.status).toBe(200);
      expect(await response.text()).toBe(expected);
      expect(response.headers.get("x-resource-sha256")).toMatch(/^[a-f0-9]{64}$/);
    }
  } finally {
    globalThis.fetch = oldFetch;
    for (const key of Object.keys(Bun.env)) delete Bun.env[key];
    Object.assign(Bun.env, oldEnv);
  }
});