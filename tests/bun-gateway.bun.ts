import { expect, test } from "bun:test";

const PLACE_ID = "138857780930989";
const requested = [];
const failures = new Set();

const oldFetch = globalThis.fetch;
const oldEnv = {
  ALLOWED_PLACE_ID: Bun.env.ALLOWED_PLACE_ID,
  GITHUB_OWNER: Bun.env.GITHUB_OWNER,
  GITHUB_REPO: Bun.env.GITHUB_REPO,
  GITHUB_REF: Bun.env.GITHUB_REF,
  GITHUB_TOKEN: Bun.env.GITHUB_TOKEN,
  SERVICE_ENABLED: Bun.env.SERVICE_ENABLED,
};

Bun.env.ALLOWED_PLACE_ID = PLACE_ID;
Bun.env.GITHUB_OWNER = "test-owner";
Bun.env.GITHUB_REPO = "test-vault";
Bun.env.GITHUB_REF = "main";
Bun.env.GITHUB_TOKEN = "";
Bun.env.SERVICE_ENABLED = "true";

globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  requested.push({ url: url.toString(), method: init?.method || "GET" });

  const pieces = url.pathname.split("/").filter(Boolean);
  const file = pieces.slice(3).join("/");

  if (failures.has(file)) {
    return new Response("upstream unavailable", { status: 503 });
  }

  const sources = {
    "loader.lua": "return 'loader'",
    "anti_httpspy.lua": "return true",
    "vault/Austerity.lua": "return 'payload'",
  };
  const body = sources[file];

  if (!body) return new Response("not found", { status: 404 });

  return new Response(body, {
    status: 200,
    headers: { "content-length": String(new TextEncoder().encode(body).length) },
  });
};

const gatewayModule = await import("../railway/gateway.ts?bun-integration");
const handler = gatewayModule.default.fetch;

test("production Bun gateway integration", async () => {
  try {
    const health = await handler(new Request("https://gateway.test/healthz"));
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({
      ok: true,
      version: "4.4.0",
      enabled: true,
    });

    const beforeRejectedRequests = requested.length;
    const wrongPlace = await handler(new Request("https://gateway.test/v1/loader?placeId=1"));
    const extraParam = await handler(new Request(
      "https://gateway.test/v1/loader?placeId=" + PLACE_ID + "&extra=1",
    ));
    const duplicatePlace = await handler(new Request(
      "https://gateway.test/v1/loader?placeId=" + PLACE_ID + "&placeId=" + PLACE_ID,
    ));
    const unknownRoute = await handler(new Request(
      "https://gateway.test/v1/unknown?placeId=" + PLACE_ID,
    ));
    const nonGet = await handler(new Request(
      "https://gateway.test/v1/loader?placeId=" + PLACE_ID,
      { method: "POST" },
    ));

    expect(wrongPlace.status).toBe(200);
    expect(wrongPlace.headers.get("content-type")).toContain("text/plain");
    expect(await wrongPlace.text()).toContain('⢀⣤⠖⠒');
    expect(extraParam.status).toBe(200);
    expect(extraParam.headers.get("content-type")).toContain("text/plain");
    expect(duplicatePlace.status).toBe(200);
    expect(duplicatePlace.headers.get("content-type")).toContain("text/plain");
    expect(unknownRoute.status).toBe(200);
    expect(unknownRoute.headers.get("content-type")).toContain("text/plain");
    expect(nonGet.status).toBe(404);

    const dotGet = await handler(new Request("https://gateway.test/.get"));
    const getRoute = await handler(new Request("https://gateway.test/get"));
    expect(dotGet.status).toBe(200);
    expect(getRoute.status).toBe(200);
    expect((await dotGet.text())).toContain('⢀⣤⠖⠒');
    expect((await getRoute.text())).toContain('⢀⣤⠖⠒');
    expect(requested.length).toBe(beforeRejectedRequests);

    const loader = await handler(new Request(
      "https://gateway.test/v1/loader?placeId=" + PLACE_ID,
    ));
    expect(loader.status).toBe(200);
    expect(await loader.text()).toBe("return 'loader'");
    expect(loader.headers.get("x-gateway-version")).toBe("4.4.0");
    expect(loader.headers.get("cache-control")).toContain("no-store");
    expect(loader.headers.get("x-resource-sha256")).toMatch(/^[a-f0-9]{64}$/);

    const guard = await handler(new Request(
      "https://gateway.test/v1/guard?placeId=" + PLACE_ID,
    ));
    expect(guard.status).toBe(200);
    expect(await guard.text()).toBe("return true");

    failures.add("vault/Austerity.lua");
    const failedScript = await handler(new Request(
      "https://gateway.test/v1/script?placeId=" + PLACE_ID,
    ));
    expect(failedScript.status).toBe(502);
    expect(await failedScript.text()).toBe("Protected resource unavailable.");

    const rawRequests = requested.filter(entry =>
      new URL(entry.url).hostname === "raw.githubusercontent.com"
    );
    expect(rawRequests.length).toBe(3);
    expect(rawRequests.every(entry => entry.method === "GET")).toBe(true);

    let lastLimited;
    for (let i = 0; i < 91; i++) {
      lastLimited = await handler(new Request("https://gateway.test/v1/loader?placeId=" + PLACE_ID));
    }
    expect(lastLimited.status).toBe(200);
    expect(await lastLimited.text()).toContain("⢀⣤⠖⠒");
  } finally {
    globalThis.fetch = oldFetch;
    for (const [key, value] of Object.entries(oldEnv)) {
      if (value === undefined) delete Bun.env[key];
      else Bun.env[key] = value;
    }
  }
});
