import test from "node:test";
import assert from "node:assert/strict";
import { createVaultServer } from "../server.js";

const PLACE_ID = "138857780930989";

async function startServer(overrides = {}) {
  const server = createVaultServer({
    env: {
      PORT: "0",
      ALLOWED_PLACE_ID: PLACE_ID,
      SERVICE_ENABLED: "true",
      ...overrides,
    },
    rootDir: process.cwd(),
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

test("health endpoint returns the gateway version", async () => {
  const app = await startServer();
  try {
    const response = await fetch(app.base + "/healthz");
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.version, "4.1.0");
  } finally {
    await app.close();
  }
});

test("loader, guard and script routes serve real repository files", async () => {
  const app = await startServer();
  try {
    for (const route of ["loader", "guard", "script"]) {
      const response = await fetch(app.base + "/v1/" + route + "?placeId=" + PLACE_ID);
      const body = await response.text();

      assert.equal(response.status, 200, route);
      assert.ok(body.length > 0, route);
      assert.match(response.headers.get("x-resource-sha256"), /^[a-f0-9]{64}$/);
      assert.equal(response.headers.get("cache-control").includes("no-store"), true);
    }
  } finally {
    await app.close();
  }
});

test("requests with the wrong PlaceId, extra query parameters or unknown paths are rejected", async () => {
  const app = await startServer();
  try {
    const wrongPlace = await fetch(app.base + "/v1/script?placeId=1");
    const extraParam = await fetch(app.base + "/v1/script?placeId=" + PLACE_ID + "&x=1");
    const unknown = await fetch(app.base + "/v1/other?placeId=" + PLACE_ID);

    assert.equal(wrongPlace.status, 404);
    assert.equal(extraParam.status, 404);
    assert.equal(unknown.status, 404);
  } finally {
    await app.close();
  }
});

test("disabled service does not serve protected resources", async () => {
  const app = await startServer({ SERVICE_ENABLED: "false" });
  try {
    const response = await fetch(app.base + "/v1/loader?placeId=" + PLACE_ID);
    assert.equal(response.status, 404);
  } finally {
    await app.close();
  }
});

test("non-GET resource requests are rejected", async () => {
  const app = await startServer();
  try {
    const response = await fetch(app.base + "/v1/script?placeId=" + PLACE_ID, {
      method: "POST",
    });
    assert.equal(response.status, 404);
  } finally {
    await app.close();
  }
});
