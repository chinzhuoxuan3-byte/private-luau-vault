import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_PLACE_ID = String(process.env.ALLOWED_PLACE_ID || "");
const OWNER = process.env.GITHUB_OWNER || "chinzhuoxuan3-byte";
const REPO = process.env.GITHUB_REPO || "private-luau-vault";
const REF = process.env.GITHUB_REF || "main";
const LOADER_PATH = process.env.LOADER_PATH || "loader.lua";
const GUARD_PATH = process.env.GUARD_PATH || "anti_httpspy.lua";
const SCRIPT_PATH = process.env.SCRIPT_PATH || "vault/Austerity.lua";
const TOKEN = process.env.GITHUB_TOKEN || "";
const PUBLIC_SOURCE_MODE = process.env.ALLOW_PUBLIC_SOURCE_TEST === "true";
const SERVICE_ENABLED = () => process.env.SERVICE_ENABLED !== "false";

const API_VERSION = "3.1.0";
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_PER_ROUTE = 60;
const CACHE_TTL_MS = 15_000;
const MAX_LOADER_BYTES = 128 * 1024;
const MAX_GUARD_BYTES = 512 * 1024;
const MAX_SCRIPT_BYTES = 4 * 1024 * 1024;

const rateBuckets = new Map();
const fileCache = new Map();
const inFlight = new Map();

function reply(res, status, body = "Not Found", contentType = "text/plain; charset=utf-8", id = randomUUID(), extraHeaders = {}) {
  res.writeHead(status, {
    "Content-Type": contentType,
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    "Pragma": "no-cache",
    "Expires": "0",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "X-Request-ID": id,
    "X-Gateway-Version": API_VERSION,
    ...extraHeaders,
  });
  res.end(body);
}

function clientAddress(req) {
  const cf = req.headers["cf-connecting-ip"];
  const real = req.headers["x-real-ip"];
  const forwarded = req.headers["x-forwarded-for"];
  const raw = cf || real || (forwarded ? String(forwarded).split(",")[0].trim() : "") || req.socket.remoteAddress || "unknown";
  return String(raw).slice(0, 80);
}

function isRateLimited(req, route) {
  const now = Date.now();
  const key = clientAddress(req) + "|" + route;
  let bucket = rateBuckets.get(key);

  if (!bucket || now - bucket.startedAt >= RATE_WINDOW_MS) {
    bucket = { startedAt: now, count: 0 };
    rateBuckets.set(key, bucket);
  }

  bucket.count++;

  if (rateBuckets.size > 6000) {
    for (const [bucketKey, value] of rateBuckets) {
      if (now - value.startedAt >= RATE_WINDOW_MS) rateBuckets.delete(bucketKey);
    }
  }

  return bucket.count > RATE_LIMIT_PER_ROUTE;
}

function githubFileUrl(path) {
  const safePath = path.split("/").filter(Boolean).map(encodeURIComponent).join("/");

  if (TOKEN) {
    return `https://api.github.com/repos/${encodeURIComponent(OWNER)}/${encodeURIComponent(REPO)}/contents/${safePath}?ref=${encodeURIComponent(REF)}`;
  }

  if (PUBLIC_SOURCE_MODE) {
    return `https://raw.githubusercontent.com/${encodeURIComponent(OWNER)}/${encodeURIComponent(REPO)}/${encodeURIComponent(REF)}/${safePath}`;
  }

  return null;
}

async function readRepoFile(path, maxBytes) {
  const cached = fileCache.get(path);
  if (cached && Date.now() < cached.expiresAt) return cached;

  const pending = inFlight.get(path);
  if (pending) return pending;

  const upstreamUrl = githubFileUrl(path);
  if (!upstreamUrl) return null;

  const task = (async () => {
    const headers = TOKEN
      ? {
          Authorization: `Bearer ${TOKEN}`,
          Accept: "application/vnd.github.raw+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "YS-Hub-Protection-Gateway",
        }
      : { "User-Agent": "YS-Hub-Protection-Gateway-Public-Mode" };

    const upstream = await fetch(upstreamUrl, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(8000),
    });

    if (!upstream.ok) {
      console.error(JSON.stringify({ event: "upstream_failure", status: upstream.status, resource: path }));
      return null;
    }

    const declaredLength = Number(upstream.headers.get("content-length") || 0);
    if (declaredLength > maxBytes) return null;

    const body = await upstream.text();
    const bytes = Buffer.byteLength(body, "utf8");
    if (!body || bytes > maxBytes) return null;

    const sha256 = createHash("sha256").update(body, "utf8").digest("hex");
    const file = { body, sha256, bytes, expiresAt: Date.now() + CACHE_TTL_MS };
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
      error: error?.name || "UnknownError",
    }));
    return null;
  } finally {
    inFlight.delete(path);
  }
}

const routes = {
  "/v1/loader": { path: LOADER_PATH, maxBytes: MAX_LOADER_BYTES, name: "loader" },
  "/v1/guard": { path: GUARD_PATH, maxBytes: MAX_GUARD_BYTES, name: "guard" },
  "/v1/script": { path: SCRIPT_PATH, maxBytes: MAX_SCRIPT_BYTES, name: "script" },
};

async function readAllResources() {
  const resources = {};
  for (const route of Object.values(routes)) {
    const file = await readRepoFile(route.path, route.maxBytes);
    if (!file) return null;
    resources[route.name] = { sha256: file.sha256, bytes: file.bytes };
  }
  return resources;
}

const server = createServer(async (req, res) => {
  const id = randomUUID();
  const startedAt = Date.now();
  let url;

  try {
    url = new URL(req.url || "/", "http://localhost");
  } catch {
    return reply(res, 404, "Not Found", undefined, id);
  }

  if (req.method === "GET" && url.pathname === "/healthz") {
    return reply(res, 200, JSON.stringify({ ok: true, version: API_VERSION }), "application/json; charset=utf-8", id);
  }

  if (req.method !== "GET" || !SERVICE_ENABLED()) return reply(res, 404, "Not Found", undefined, id);

  const isManifest = url.pathname === "/v1/manifest";
  const route = routes[url.pathname];
  if ((!route && !isManifest) || !ALLOWED_PLACE_ID) return reply(res, 404, "Not Found", undefined, id);

  const params = [...url.searchParams.entries()];
  if (params.length !== 1 || params[0][0] !== "placeId" || params[0][1] !== ALLOWED_PLACE_ID) {
    return reply(res, 404, "Not Found", undefined, id);
  }

  if (!TOKEN && !PUBLIC_SOURCE_MODE) {
    return reply(res, 503, "Source provider is not configured.", undefined, id, {
      "X-Gateway-Error": "source_provider_unconfigured",
    });
  }

  if (isRateLimited(req, url.pathname)) {
    return reply(res, 429, "Rate limit exceeded.", undefined, id, {
      "Retry-After": "60",
      "X-Gateway-Error": "rate_limited",
    });
  }

  if (isManifest) {
    const resources = await readAllResources();
    if (!resources) {
      return reply(res, 502, "Upstream resource unavailable.", undefined, id, {
        "X-Gateway-Error": "upstream_unavailable",
      });
    }

    const body = JSON.stringify({ apiVersion: API_VERSION, repositoryRevision: REF, resources });
    console.log(JSON.stringify({ event: "gateway_request", requestId: id, route: url.pathname, status: 200, elapsedMs: Date.now() - startedAt }));
    return reply(res, 200, body, "application/json; charset=utf-8", id);
  }

  const file = await readRepoFile(route.path, route.maxBytes);
  if (!file) {
    return reply(res, 502, "Upstream resource unavailable.", undefined, id, {
      "X-Gateway-Error": "upstream_unavailable",
    });
  }

  if (route.name === "loader" && (!file.body.includes("/v1/guard") || !file.body.includes("/v1/script"))) {
    return reply(res, 502, "Bootstrap resource failed validation.", undefined, id, {
      "X-Gateway-Error": "resource_validation_failed",
    });
  }

  console.log(JSON.stringify({
    event: "gateway_request",
    requestId: id,
    route: url.pathname,
    status: 200,
    bytes: file.bytes,
    elapsedMs: Date.now() - startedAt,
  }));

  return reply(res, 200, file.body, "text/plain; charset=utf-8", id, {
    "X-Resource-SHA256": file.sha256,
    "X-Resource-Bytes": String(file.bytes),
    "X-Repository-Revision": REF,
    "ETag": `"${file.sha256}"`,
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`YS-Hub Protection Gateway v${API_VERSION} listening on port ${PORT}`);
});
