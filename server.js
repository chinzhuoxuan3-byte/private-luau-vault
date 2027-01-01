import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const VERSION = "4.1.0";
const WINDOW_MS = 60_000;
const RATE_LIMIT = 90;
const CACHE_TTL_MS = 8_000;
const MAX_LOADER_BYTES = 128 * 1024;
const MAX_GUARD_BYTES = 512 * 1024;
const MAX_SCRIPT_BYTES = 4 * 1024 * 1024;

const ROUTES = Object.freeze({
  "/v1/loader": { file: "loader.lua", maxBytes: MAX_LOADER_BYTES },
  "/v1/guard": { file: "anti_httpspy.lua", maxBytes: MAX_GUARD_BYTES },
  "/v1/script": { file: "vault/Austerity.lua", maxBytes: MAX_SCRIPT_BYTES },
});

export function createVaultServer(options = {}) {
  const env = options.env || process.env;
  const rootDir = path.resolve(options.rootDir || process.cwd());
  const allowedPlaceId = String(env.ALLOWED_PLACE_ID || "138857780930989");
  const enabled = env.SERVICE_ENABLED !== "false";
  const buckets = new Map();
  const cache = new Map();
  const inFlight = new Map();

  function reply(res, status, body = "Not Found", requestId = randomUUID(), extra = {}) {
    const payload = String(body);
    res.writeHead(status, {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Length": String(Buffer.byteLength(payload)),
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      "Pragma": "no-cache",
      "Expires": "0",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "X-Request-ID": requestId,
      "X-Gateway-Version": VERSION,
      ...extra,
    });
    res.end(payload);
  }

  function clientAddress(req) {
    const forwarded = req.headers["x-forwarded-for"];
    const raw = forwarded
      ? String(forwarded).split(",")[0].trim()
      : req.socket.remoteAddress || "unknown";
    return raw.slice(0, 80);
  }

  function isLimited(req, route) {
    const now = Date.now();
    const key = clientAddress(req) + "|" + route;
    let bucket = buckets.get(key);

    if (!bucket || now - bucket.startedAt >= WINDOW_MS) {
      bucket = { startedAt: now, count: 0 };
      buckets.set(key, bucket);
    }

    bucket.count++;

    if (buckets.size > 6000) {
      for (const [keyToCheck, value] of buckets) {
        if (now - value.startedAt >= WINDOW_MS) buckets.delete(keyToCheck);
      }
    }

    return bucket.count > RATE_LIMIT;
  }

  async function getResource(route) {
    const cached = cache.get(route.file);
    if (cached && Date.now() < cached.expiresAt) return cached;

    const pending = inFlight.get(route.file);
    if (pending) return pending;

    const task = (async () => {
      const target = path.resolve(rootDir, route.file);
      if (!target.startsWith(rootDir + path.sep)) return null;

      const actualPath = await realpath(target);
      if (!actualPath.startsWith(rootDir + path.sep)) return null;

      const source = await readFile(actualPath);
      if (source.length === 0 || source.length > route.maxBytes) return null;

      const body = source.toString("utf8");
      if (!body.trim()) return null;

      const value = {
        body,
        bytes: source.length,
        sha256: createHash("sha256").update(source).digest("hex"),
        expiresAt: Date.now() + CACHE_TTL_MS,
      };

      cache.set(route.file, value);
      return value;
    })();

    inFlight.set(route.file, task);
    try {
      return await task;
    } catch (error) {
      console.error(JSON.stringify({
        event: "resource_read_failed",
        resource: route.file,
        error: error instanceof Error ? error.code || error.name : "UnknownError",
      }));
      return null;
    } finally {
      inFlight.delete(route.file);
    }
  }

  async function handle(req, res) {
    const requestId = randomUUID();
    const startedAt = Date.now();
    let url;

    try {
      url = new URL(req.url || "/", "http://localhost");
    } catch {
      return reply(res, 400, "Bad Request", requestId);
    }

    if (req.method === "GET" && url.pathname === "/healthz") {
      return reply(
        res,
        200,
        JSON.stringify({ ok: true, version: VERSION }),
        requestId,
        { "Content-Type": "application/json; charset=utf-8" },
      );
    }

    if (!enabled || req.method !== "GET") {
      return reply(res, 404, "Not Found", requestId);
    }

    const route = ROUTES[url.pathname];
    if (!route || !allowedPlaceId) {
      return reply(res, 404, "Not Found", requestId);
    }

    const params = [...url.searchParams.entries()];
    if (
      params.length !== 1 ||
      params[0][0] !== "placeId" ||
      params[0][1] !== allowedPlaceId
    ) {
      return reply(res, 404, "Not Found", requestId);
    }

    if (isLimited(req, url.pathname)) {
      return reply(res, 429, "Rate limit exceeded.", requestId, {
        "Retry-After": "60",
        "X-Gateway-Error": "rate_limited",
      });
    }

    const resource = await getResource(route);
    if (!resource) {
      return reply(res, 502, "Protected resource unavailable.", requestId, {
        "X-Gateway-Error": "resource_unavailable",
      });
    }

    console.log(JSON.stringify({
      event: "gateway_request",
      requestId,
      route: url.pathname,
      status: 200,
      bytes: resource.bytes,
      elapsedMs: Date.now() - startedAt,
    }));

    return reply(res, 200, resource.body, requestId, {
      "X-Resource-SHA256": resource.sha256,
      "X-Resource-Bytes": String(resource.bytes),
      ETag: '"' + resource.sha256 + '"',
    });
  }

  return createServer((req, res) => {
    handle(req, res).catch(error => {
      console.error(JSON.stringify({
        event: "request_failed",
        error: error instanceof Error ? error.name : "UnknownError",
      }));

      if (!res.headersSent) {
        reply(res, 500, "Internal Server Error", randomUUID(), {
          "X-Gateway-Error": "internal_error",
        });
      } else {
        res.destroy();
      }
    });
  });
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const server = createVaultServer();
  const port = Number(process.env.PORT || 3000);
  server.listen(port, "0.0.0.0", () => {
    console.log("Private Luau Vault Gateway v" + VERSION + " listening on " + port);
  });
}
