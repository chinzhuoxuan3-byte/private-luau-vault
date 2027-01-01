import { createServer } from "node:http";
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { pathToFileURL } from "node:url";

const API_VERSION = "4.0.0";
const RATE_WINDOW_MS = 60_000;
const RESOURCE_RATE_LIMIT = 60;
const REDEEM_RATE_LIMIT = 60;
const ISSUE_RATE_LIMIT = 30;
const ISSUE_PER_USER_LIMIT = 5;
const TICKET_TTL_MS = 30_000;
const SESSION_TTL_MS = 120_000;
const SESSION_MAX_USES = 8;
const CACHE_TTL_MS = 15_000;
const MAX_BODY_BYTES = 2_048;
const MAX_LOADER_BYTES = 128 * 1_024;
const MAX_GUARD_BYTES = 512 * 1_024;
const MAX_SCRIPT_BYTES = 4 * 1_024 * 1_024;

function hashToken(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function newToken() {
  return randomBytes(32).toString("hex");
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ""), "utf8");
  const b = Buffer.from(String(right || ""), "utf8");
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

function exactQuery(url, expectedKeys) {
  const entries = [...url.searchParams.entries()];
  return entries.length === expectedKeys.length &&
    entries.every(([key]) => expectedKeys.includes(key)) &&
    expectedKeys.every(key => url.searchParams.has(key));
}

async function readJsonBody(req) {
  const declaredLength = Number(req.headers["content-length"] || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    const error = new Error("request_too_large");
    error.statusCode = 413;
    throw error;
  }

  const chunks = [];
  let total = 0;
  let tooLarge = false;

  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      tooLarge = true;
      continue;
    }
    chunks.push(chunk);
  }

  if (tooLarge) {
    const error = new Error("request_too_large");
    error.statusCode = 413;
    throw error;
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) {
    const error = new Error("empty_body");
    error.statusCode = 400;
    throw error;
  }

  try {
    return JSON.parse(raw);
  } catch {
    const error = new Error("invalid_json");
    error.statusCode = 400;
    throw error;
  }
}

export function createVaultServer(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  const config = {
    port: Number(env.PORT || 3000),
    placeId: String(env.ALLOWED_PLACE_ID || ""),
    owner: String(env.GITHUB_OWNER || "chinzhuoxuan3-byte"),
    repo: String(env.GITHUB_REPO || "private-luau-vault"),
    ref: String(env.GITHUB_REF || "main"),
    githubToken: String(env.GITHUB_TOKEN || ""),
    serverSecret: String(env.ROBLOX_SERVER_SECRET || ""),
    serviceEnabled: env.SERVICE_ENABLED !== "false",
    sessionRequired: env.SESSION_AUTH_REQUIRED !== "false",
    loaderPath: String(env.LOADER_PATH || "loader.lua"),
    sessionLoaderPath: String(env.SESSION_LOADER_PATH || "loader.session.lua"),
    guardPath: String(env.GUARD_PATH || "anti_httpspy.lua"),
    scriptPath: String(env.SCRIPT_PATH || "vault/Austerity.lua"),
  };

  const tickets = new Map();
  const sessions = new Map();
  const issueBuckets = new Map();
  const rateBuckets = new Map();
  const fileCache = new Map();
  const inFlight = new Map();

  function send(res, status, body, contentType, requestId, extraHeaders = {}) {
    const payload = String(body);
    res.writeHead(status, {
      "Content-Type": contentType || "text/plain; charset=utf-8",
      "Content-Length": String(Buffer.byteLength(payload)),
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      "Pragma": "no-cache",
      "Expires": "0",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "X-Request-ID": requestId,
      "X-Gateway-Version": API_VERSION,
      ...extraHeaders,
    });
    res.end(payload);
  }

  function sendJson(res, status, value, requestId, extraHeaders = {}) {
    send(
      res,
      status,
      JSON.stringify(value),
      "application/json; charset=utf-8",
      requestId,
      {
        "X-Gateway-Error": status >= 400 ? String(value.error || "request_failed") : "none",
        ...extraHeaders,
      },
    );
  }

  function clientAddress(req) {
    const forwarded = req.headers["cf-connecting-ip"] ||
      req.headers["x-real-ip"] ||
      req.socket.remoteAddress ||
      "unknown";
    return String(forwarded).slice(0, 80);
  }

  function isRateLimited(req, route, limit) {
    const now = Date.now();
    const key = clientAddress(req) + "|" + route;
    let bucket = rateBuckets.get(key);

    if (!bucket || now - bucket.startedAt >= RATE_WINDOW_MS) {
      bucket = { startedAt: now, count: 0 };
      rateBuckets.set(key, bucket);
    }

    bucket.count++;

    if (rateBuckets.size > 6_000) {
      for (const [bucketKey, value] of rateBuckets) {
        if (now - value.startedAt >= RATE_WINDOW_MS) {
          rateBuckets.delete(bucketKey);
        }
      }
    }

    return bucket.count > limit;
  }

  function cleanupAuthState() {
    const now = Date.now();

    for (const [key, value] of tickets) {
      if (now >= value.expiresAt) tickets.delete(key);
    }

    for (const [key, value] of sessions) {
      if (now >= value.expiresAt || value.uses >= SESSION_MAX_USES) {
        sessions.delete(key);
      }
    }

    for (const [key, value] of issueBuckets) {
      if (now - value.startedAt >= RATE_WINDOW_MS) issueBuckets.delete(key);
    }
  }

  function ticketIssueLimited(jobId, userId) {
    const now = Date.now();
    const key = jobId + "|" + userId;
    let bucket = issueBuckets.get(key);

    if (!bucket || now - bucket.startedAt >= RATE_WINDOW_MS) {
      bucket = { startedAt: now, count: 0 };
      issueBuckets.set(key, bucket);
    }

    bucket.count++;
    cleanupAuthState();
    return bucket.count > ISSUE_PER_USER_LIMIT;
  }

  async function readRepoFile(path, maxBytes) {
    const cached = fileCache.get(path);
    if (cached && Date.now() < cached.expiresAt) return cached;

    const pending = inFlight.get(path);
    if (pending) return pending;

    if (!config.githubToken) return null;

    const segments = path.split("/").filter(Boolean);
    if (!segments.length || segments.some(part => part === "." || part === "..")) {
      return null;
    }

    const safePath = segments.map(encodeURIComponent).join("/");
    const url = "https://api.github.com/repos/" +
      encodeURIComponent(config.owner) + "/" +
      encodeURIComponent(config.repo) + "/contents/" +
      safePath + "?ref=" + encodeURIComponent(config.ref);

    const task = (async () => {
      const upstream = await fetchImpl(url, {
        method: "GET",
        headers: {
          Authorization: "Bearer " + config.githubToken,
          Accept: "application/vnd.github.raw+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "Private-Luau-Vault-Gateway",
        },
        signal: AbortSignal.timeout(8_000),
      });

      if (!upstream.ok) {
        console.error(JSON.stringify({
          event: "upstream_failure",
          status: upstream.status,
          resource: path,
        }));
        return null;
      }

      const declaredLength = Number(upstream.headers.get("content-length") || 0);
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) return null;

      const body = await upstream.text();
      const bytes = Buffer.byteLength(body, "utf8");
      if (!body || bytes > maxBytes) return null;

      const file = {
        body,
        bytes,
        sha256: createHash("sha256").update(body, "utf8").digest("hex"),
        expiresAt: Date.now() + CACHE_TTL_MS,
      };

      fileCache.set(path, file);
      return file;
    })();

    inFlight.set(path, task);

    try {
      return await task;
    } catch (error) {
      console.error(JSON.stringify({
        event: "upstream_exception",
        resource: path,
        error: error instanceof Error ? error.name : "UnknownError",
      }));
      return null;
    } finally {
      inFlight.delete(path);
    }
  }

  async function issueSessionTicket(req, res, requestId) {
    if (!config.serverSecret || config.serverSecret.length < 32) {
      return sendJson(res, 503, { ok: false, error: "session_issuer_not_configured" }, requestId);
    }

    if (!config.placeId) {
      return sendJson(res, 503, { ok: false, error: "place_id_not_configured" }, requestId);
    }

    if (!safeEqual(req.headers["x-ys-vault-server-key"], config.serverSecret)) {
      return sendJson(res, 401, { ok: false, error: "server_auth_failed" }, requestId);
    }

    if (isRateLimited(req, "session_issue", ISSUE_RATE_LIMIT)) {
      return sendJson(res, 429, { ok: false, error: "ticket_issue_rate_limited" }, requestId, {
        "Retry-After": "60",
      });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      const status = Number(error.statusCode || 400);
      return sendJson(res, status, {
        ok: false,
        error: status === 413 ? "request_too_large" : "invalid_request_body",
      }, requestId);
    }

    const placeId = String(body?.placeId ?? "");
    const userId = String(body?.userId ?? "");
    const jobId = String(body?.jobId ?? "");

    if (
      placeId !== config.placeId ||
      !/^[1-9][0-9]{0,19}$/.test(userId) ||
      !/^[a-zA-Z0-9-]{8,80}$/.test(jobId)
    ) {
      return sendJson(res, 403, { ok: false, error: "invalid_server_session" }, requestId);
    }

    if (ticketIssueLimited(jobId, userId)) {
      return sendJson(res, 429, { ok: false, error: "ticket_rate_limited" }, requestId, {
        "Retry-After": "60",
      });
    }

    if (tickets.size > 20_000) cleanupAuthState();
    if (tickets.size > 20_000) {
      return sendJson(res, 503, { ok: false, error: "ticket_capacity_reached" }, requestId);
    }

    const ticket = newToken();
    tickets.set(hashToken(ticket), {
      placeId,
      userId,
      jobId,
      expiresAt: Date.now() + TICKET_TTL_MS,
    });

    console.log(JSON.stringify({
      event: "session_ticket_issued",
      requestId,
      placeId,
    }));

    return sendJson(res, 201, {
      ok: true,
      ticket,
      expiresIn: TICKET_TTL_MS / 1_000,
    }, requestId);
  }

  async function redeemSessionTicket(url, req, res, requestId) {
    if (!config.placeId) {
      return sendJson(res, 503, { ok: false, error: "place_id_not_configured" }, requestId);
    }

    if (!exactQuery(url, ["ticket", "placeId", "userId", "jobId"])) {
      return sendJson(res, 400, { ok: false, error: "invalid_request_parameters" }, requestId);
    }

    if (isRateLimited(req, "session_redeem", REDEEM_RATE_LIMIT)) {
      return sendJson(res, 429, { ok: false, error: "redeem_rate_limited" }, requestId, {
        "Retry-After": "60",
      });
    }

    const ticket = url.searchParams.get("ticket") || "";
    const placeId = url.searchParams.get("placeId") || "";
    const userId = url.searchParams.get("userId") || "";
    const jobId = url.searchParams.get("jobId") || "";

    if (!/^[a-f0-9]{64}$/.test(ticket) || placeId !== config.placeId) {
      return sendJson(res, 401, { ok: false, error: "invalid_ticket" }, requestId);
    }

    cleanupAuthState();

    const ticketKey = hashToken(ticket);
    const record = tickets.get(ticketKey);

    if (!record || Date.now() >= record.expiresAt) {
      tickets.delete(ticketKey);
      return sendJson(res, 401, { ok: false, error: "ticket_expired_or_used" }, requestId);
    }

    if (
      record.placeId !== placeId ||
      record.userId !== userId ||
      record.jobId !== jobId
    ) {
      return sendJson(res, 401, { ok: false, error: "ticket_binding_mismatch" }, requestId);
    }

    tickets.delete(ticketKey);

    if (sessions.size > 20_000) cleanupAuthState();
    if (sessions.size > 20_000) {
      return sendJson(res, 503, { ok: false, error: "session_capacity_reached" }, requestId);
    }

    const session = newToken();
    sessions.set(hashToken(session), {
      placeId,
      userId,
      jobId,
      expiresAt: Date.now() + SESSION_TTL_MS,
      uses: 0,
    });

    console.log(JSON.stringify({
      event: "session_ticket_redeemed",
      requestId,
      placeId,
    }));

    return sendJson(res, 200, {
      ok: true,
      session,
      expiresIn: SESSION_TTL_MS / 1_000,
    }, requestId);
  }

  async function authorizeSession(url) {
    const token = url.searchParams.get("session") || "";
    const placeId = url.searchParams.get("placeId") || "";
    const userId = url.searchParams.get("userId") || "";
    const jobId = url.searchParams.get("jobId") || "";

    if (
      !/^[a-f0-9]{64}$/.test(token) ||
      placeId !== config.placeId ||
      !/^[1-9][0-9]{0,19}$/.test(userId) ||
      !/^[a-zA-Z0-9-]{8,80}$/.test(jobId)
    ) {
      return { ok: false, status: 401, error: "session_required" };
    }

    cleanupAuthState();

    const sessionKey = hashToken(token);
    const record = sessions.get(sessionKey);

    if (!record || Date.now() >= record.expiresAt) {
      sessions.delete(sessionKey);
      return { ok: false, status: 401, error: "session_expired_or_invalid" };
    }

    if (
      record.placeId !== placeId ||
      record.userId !== userId ||
      record.jobId !== jobId
    ) {
      return { ok: false, status: 401, error: "session_binding_mismatch" };
    }

    if (record.uses >= SESSION_MAX_USES) {
      sessions.delete(sessionKey);
      return { ok: false, status: 401, error: "session_use_limit_reached" };
    }

    record.uses++;
    return { ok: true };
  }

  function routeFor(pathname) {
    if (pathname === "/v1/loader") {
      return {
        path: config.sessionRequired ? config.sessionLoaderPath : config.loaderPath,
        name: config.sessionRequired ? "session-loader" : "loader",
        maxBytes: MAX_LOADER_BYTES,
        protected: false,
      };
    }

    if (config.sessionRequired) {
      if (pathname === "/v2/loader") {
        return {
          path: config.sessionLoaderPath,
          name: "session-loader",
          maxBytes: MAX_LOADER_BYTES,
          protected: false,
        };
      }
      if (pathname === "/v2/guard") {
        return {
          path: config.guardPath,
          name: "session-guard",
          maxBytes: MAX_GUARD_BYTES,
          protected: true,
        };
      }
      if (pathname === "/v2/script") {
        return {
          path: config.scriptPath,
          name: "session-script",
          maxBytes: MAX_SCRIPT_BYTES,
          protected: true,
        };
      }
      return null;
    }

    if (pathname === "/v1/guard") {
      return {
        path: config.guardPath,
        name: "guard",
        maxBytes: MAX_GUARD_BYTES,
        protected: false,
      };
    }
    if (pathname === "/v1/script") {
      return {
        path: config.scriptPath,
        name: "script",
        maxBytes: MAX_SCRIPT_BYTES,
        protected: false,
      };
    }

    return null;
  }

  async function handle(req, res) {
    const requestId = randomUUID();
    const startedAt = Date.now();
    let url;

    try {
      url = new URL(req.url || "/", "http://localhost");
    } catch {
      return send(res, 400, "Bad Request", undefined, requestId);
    }

    if (url.pathname === "/healthz" && req.method === "GET") {
      return sendJson(res, 200, {
        ok: true,
        version: API_VERSION,
        sessionAuthRequired: config.sessionRequired,
        enabled: config.serviceEnabled,
      }, requestId);
    }

    if (url.pathname === "/v1/session/issue") {
      if (req.method !== "POST") {
        return sendJson(res, 405, { ok: false, error: "method_not_allowed" }, requestId, {
          Allow: "POST",
        });
      }
      if (!config.serviceEnabled) {
        return sendJson(res, 404, { ok: false, error: "not_found" }, requestId);
      }
      return issueSessionTicket(req, res, requestId);
    }

    if (url.pathname === "/v1/session/redeem") {
      if (req.method !== "GET") {
        return sendJson(res, 405, { ok: false, error: "method_not_allowed" }, requestId, {
          Allow: "GET",
        });
      }
      if (!config.serviceEnabled) {
        return sendJson(res, 404, { ok: false, error: "not_found" }, requestId);
      }
      return redeemSessionTicket(url, req, res, requestId);
    }

    if (req.method !== "GET" || !config.serviceEnabled) {
      return send(res, 404, "Not Found", undefined, requestId);
    }

    const route = routeFor(url.pathname);
    if (!route || !config.placeId) {
      return send(res, 404, "Not Found", undefined, requestId);
    }

    const expectedKeys = route.protected
      ? ["placeId", "session", "userId", "jobId"]
      : ["placeId"];

    if (!exactQuery(url, expectedKeys) || url.searchParams.get("placeId") !== config.placeId) {
      return send(res, 404, "Not Found", undefined, requestId);
    }

    if (!config.githubToken) {
      return send(res, 503, "Source provider is not configured.", undefined, requestId, {
        "X-Gateway-Error": "source_provider_unconfigured",
      });
    }

    const rateLimit = isRateLimited(req, url.pathname, RESOURCE_RATE_LIMIT);
    if (rateLimit) {
      return send(res, 429, "Rate limit exceeded.", undefined, requestId, {
        "Retry-After": "60",
        "X-Gateway-Error": "rate_limited",
      });
    }

    if (route.protected) {
      const auth = await authorizeSession(url);
      if (!auth.ok) {
        return sendJson(res, auth.status, { ok: false, error: auth.error }, requestId);
      }
    }

    const file = await readRepoFile(route.path, route.maxBytes);
    if (!file) {
      return send(res, 502, "Upstream resource unavailable.", undefined, requestId, {
        "X-Gateway-Error": "upstream_unavailable",
      });
    }

    console.log(JSON.stringify({
      event: "gateway_request",
      requestId,
      route: url.pathname,
      status: 200,
      bytes: file.bytes,
      elapsedMs: Date.now() - startedAt,
    }));

    return send(res, 200, file.body, "text/plain; charset=utf-8", requestId, {
      "X-Resource-SHA256": file.sha256,
      "X-Resource-Bytes": String(file.bytes),
      "X-Repository-Revision": config.ref,
      ETag: '"' + file.sha256 + '"',
    });
  }

  return createServer((req, res) => {
    handle(req, res).catch(error => {
      console.error(JSON.stringify({
        event: "request_failure",
        error: error instanceof Error ? error.name : "UnknownError",
      }));

      if (!res.headersSent) {
        send(res, 500, "Internal Server Error", undefined, randomUUID(), {
          "X-Gateway-Error": "internal_error",
        });
      } else {
        res.destroy();
      }
    });
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = createVaultServer();
  const port = Number(process.env.PORT || 3000);
  server.listen(port, "0.0.0.0", () => {
    console.log("Private Luau Vault Gateway v" + API_VERSION + " listening on port " + port);
  });
}
