import test from "node:test";
import assert from "node:assert/strict";
import { createVaultServer } from "../server.js";

const PLACE_ID = "138857780930989";
const USER_ID = "123456789";
const JOB_ID = "01234567-89ab-cdef-0123-456789abcdef";
const SERVER_SECRET = "test-server-secret-with-at-least-32-characters";

function makeFetch() {
  return async (url, options = {}) => {
    assert.equal(options.method, "GET");
    assert.equal(options.headers.Authorization, "Bearer test-read-only-token");

    const file = decodeURIComponent(new URL(url).pathname.split("/").pop());
    const body = "mock-source:" + file;

    return new Response(body, {
      status: 200,
      headers: { "content-length": String(Buffer.byteLength(body)) },
    });
  };
}

async function startTestServer(overrides = {}) {
  const env = {
    PORT: "0",
    ALLOWED_PLACE_ID: PLACE_ID,
    GITHUB_OWNER: "test-owner",
    GITHUB_REPO: "test-vault",
    GITHUB_REF: "main",
    GITHUB_TOKEN: "test-read-only-token",
    ROBLOX_SERVER_SECRET: SERVER_SECRET,
    SESSION_AUTH_REQUIRED: "true",
    SERVICE_ENABLED: "true",
    ...overrides,
  };

  const server = createVaultServer({ env, fetchImpl: makeFetch() });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  return {
    base: "http://127.0.0.1:" + address.port,
    close: async () => {
      await new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections?.();
      });
    },
  };
}

async function issueTicket(base, secret = SERVER_SECRET) {
  return fetch(base + "/v1/session/issue", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-YS-Vault-Server-Key": secret,
    },
    body: JSON.stringify({
      placeId: PLACE_ID,
      userId: USER_ID,
      jobId: JOB_ID,
    }),
  });
}

async function redeemTicket(base, ticket, userId = USER_ID) {
  const url = new URL(base + "/v1/session/redeem");
  url.searchParams.set("ticket", ticket);
  url.searchParams.set("placeId", PLACE_ID);
  url.searchParams.set("userId", userId);
  url.searchParams.set("jobId", JOB_ID);
  return fetch(url);
}

function protectedUrl(base, session, userId = USER_ID) {
  const url = new URL(base + "/v2/script");
  url.searchParams.set("placeId", PLACE_ID);
  url.searchParams.set("userId", userId);
  url.searchParams.set("jobId", JOB_ID);
  url.searchParams.set("session", session);
  return url;
}

test("health endpoint reports the configured secure mode", async () => {
  const app = await startTestServer();
  try {
    const response = await fetch(app.base + "/healthz");
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.sessionAuthRequired, true);
  } finally {
    await app.close();
  }
});

test("ticket issuance requires the server secret", async () => {
  const app = await startTestServer();
  try {
    const response = await issueTicket(app.base, "wrong-secret");
    const body = await response.json();

    assert.equal(response.status, 401);
    assert.equal(body.error, "server_auth_failed");
  } finally {
    await app.close();
  }
});

test("tickets are one-use and protected resources require the matching session", async () => {
  const app = await startTestServer();
  try {
    const issued = await issueTicket(app.base);
    const issuedBody = await issued.json();

    assert.equal(issued.status, 201);
    assert.equal(issuedBody.ticket.length, 64);

    const redeemed = await redeemTicket(app.base, issuedBody.ticket);
    const redeemedBody = await redeemed.json();

    assert.equal(redeemed.status, 200);
    assert.equal(redeemedBody.session.length, 64);

    const reused = await redeemTicket(app.base, issuedBody.ticket);
    assert.equal(reused.status, 401);

    const wrongUser = await fetch(protectedUrl(app.base, redeemedBody.session, "987654321"));
    assert.equal(wrongUser.status, 401);

    const legacyBypass = await fetch(app.base + "/v1/script?placeId=" + PLACE_ID);
    assert.equal(legacyBypass.status, 404);

    const source = await fetch(protectedUrl(app.base, redeemedBody.session));
    assert.equal(source.status, 200);
    assert.equal(await source.text(), "mock-source:Austerity.lua");
  } finally {
    await app.close();
  }
});

test("a session stops working after eight protected resource requests", async () => {
  const app = await startTestServer();
  try {
    const issued = await issueTicket(app.base);
    const issuedBody = await issued.json();
    const redeemed = await redeemTicket(app.base, issuedBody.ticket);
    const redeemedBody = await redeemed.json();

    for (let index = 0; index < 8; index++) {
      const response = await fetch(protectedUrl(app.base, redeemedBody.session));
      assert.equal(response.status, 200);
    }

    const ninth = await fetch(protectedUrl(app.base, redeemedBody.session));
    assert.equal(ninth.status, 401);
  } finally {
    await app.close();
  }
});

test("the source gateway fails closed when its GitHub token is absent", async () => {
  const app = await startTestServer({ GITHUB_TOKEN: "" });
  try {
    const response = await fetch(app.base + "/v1/loader?placeId=" + PLACE_ID);
    assert.equal(response.status, 503);
  } finally {
    await app.close();
  }
});

test("legacy resource routes are available only when session auth is explicitly disabled", async () => {
  const app = await startTestServer({ SESSION_AUTH_REQUIRED: "false" });
  try {
    const response = await fetch(app.base + "/v1/script?placeId=" + PLACE_ID);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "mock-source:Austerity.lua");

    const secureRoute = await fetch(app.base + "/v2/script?placeId=" + PLACE_ID);
    assert.equal(secureRoute.status, 404);
  } finally {
    await app.close();
  }
});
