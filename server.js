import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

const VERSION = "4.4.0";
const WINDOW_MS = 60_000;
const RATE_LIMIT = 90;
const CACHE_TTL_MS = 8_000;
const LIMITS = Object.freeze({
  "loader.lua": 128 * 1024,
  "anti_httpspy.lua": 512 * 1024,
  "vault/Austerity.lua": 4 * 1024 * 1024,
});
const ROUTES = Object.freeze({
  "/v1/loader": "loader.lua",
  "/v1/guard": "anti_httpspy.lua",
  "/v1/script": "vault/Austerity.lua",
});

const TROLL_TEXT = `⠀⠀⠀⠀⠀⢀⣤⠖⠒⠒⠒⢒⡒⠒⠒⠒⠒⠒⠲⠦⠤⢤⣤⣄⣀⠀⠀⠀⠀⠀
⠀⠀⠀⠀⣠⠟⠀⢀⠠⣐⢭⡐⠂⠬⠭⡁⠐⠒⠀⠀⣀⣒⣒⠐⠈⠙⢦⣄⠀⠀
⠀⠀⠀⣰⠏⠀⠐⠡⠪⠂⣁⣀⣀⣀⡀⠰⠀⠀⠀⢨⠂⠀⠀⠈⢢⠀⠀⢹⠀⠀
⠀⣠⣾⠿⠤⣤⡀⠤⡢⡾⠿⠿⠿⣬⣉⣷⠀⠀⢀⣨⣶⣾⡿⠿⠆⠤⠤⠌⡳⣄
⣰⢫⢁⡾⠋⢹⡙⠓⠦⠤⠴⠛⠀⠀⠈⠁⠀⠀⠀⢹⡀⠀⢠⣄⣤⢶⠲⠍⡎⣾
⢿⠸⠸⡇⠶⢿⡙⠳⢦⣄⣀⠐⠒⠚⣞⢛⣀⡀⠀⠀⢹⣶⢄⡀⠀⣸⡄⠠⣃⣿
⠈⢷⣕⠋⠀⠘⢿⡶⣤⣧⡉⠙⠓⣶⠿⣬⣀⣀⣐⡶⠋⣀⣀⣬⢾⢻⣿⠀⣼⠃
⠀⠀⠙⣦⠀⠀⠈⠳⣄⡟⠛⠿⣶⣯⣤⣀⣀⣏⣉⣙⣏⣉⣸⣧⣼⣾⣿⠀⡇⠀
⠀⠀⠀⠘⢧⡀⠀⠀⠈⠳⣄⡀⣸⠃⠉⠙⢻⠻⠿⢿⡿⢿⡿⢿⢿⣿⡟⠀⣧⠀
⠀⠀⠀⠀⠀⠙⢦⣐⠤⣒⠄⣉⠓⠶⠤⣤⣼⣀⣀⣼⣀⣼⣥⠿⠾⠛⠁⠀⢿⠀
⠀⠀⠀⠀⠀⠀⠀⠈⠙⠦⣭⣐⠉⠴⢂⡤⠀⠐⠀⠒⠒⢀⡀⠀⠄⠁⡠⠀⢸⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠙⠲⢤⣀⣀⠉⠁⠀⠀⠀⠒⠒⠒⠉⠀⢀⡾⠀
⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠉⠛⠲⠦⠤⠤⠤⠤⠴⠞⠋⠀⠀`;

export function createVaultServer(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const owner = String(env.GITHUB_OWNER || "chinzhuoxuan3-byte");
  const repo = String(env.GITHUB_REPO || "private-luau-vault");
  const ref = String(env.GITHUB_REF || "main");
  const token = String(env.GITHUB_TOKEN || "");
  const placeId = String(env.ALLOWED_PLACE_ID || "138857780930989");
  const enabled = env.SERVICE_ENABLED !== "false";
  const buckets = new Map();
  const cache = new Map();
  const inFlight = new Map();

  function reply(res, status, body = "Not Found", id = randomUUID(), extra = {}) {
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
      "X-Request-ID": id,
      "X-Gateway-Version": VERSION,
      ...extra,
    });
    res.end(payload);
  }

  function clientAddress(req) {
    const cf = req.headers["cf-connecting-ip"];
    if (cf) return String(cf).slice(0, 80);
    const real = req.headers["x-real-ip"];
    if (real) return String(real).slice(0, 80);
    const forwarded = req.headers["x-forwarded-for"];
    if (forwarded) {
      const chain = String(forwarded).split(",").map(v => v.trim()).filter(Boolean);
      if (chain.length) return chain[chain.length - 1].slice(0, 80);
    }
    return String(req.socket.remoteAddress || "unknown").slice(0, 80);
  }

  function isLimited(req, route, limit = RATE_LIMIT) {
    const now = Date.now();
    const key = clientAddress(req) + "|" + route;
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.startedAt >= WINDOW_MS) {
      bucket = { startedAt: now, count: 0 };
      buckets.set(key, bucket);
    }
    bucket.count++;
    if (buckets.size > 6000) {
      for (const [k, v] of buckets) {
        if (now - v.startedAt >= WINDOW_MS) buckets.delete(k);
      }
      while (buckets.size > 6000) buckets.delete(buckets.keys().next().value);
    }
    return bucket.count > limit;
  }

  function getUpstream(file) {
    const safePath = file.split("/").map(encodeURIComponent).join("/");
    if (token) {
      return {
        url: "https://api.github.com/repos/" + encodeURIComponent(owner) + "/" +
          encodeURIComponent(repo) + "/contents/" + safePath + "?ref=" + encodeURIComponent(ref),
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/vnd.github.raw+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "Private-Luau-Vault-Gateway",
        },
      };
    }
    return {
      url: "https://raw.githubusercontent.com/" + encodeURIComponent(owner) + "/" +
        encodeURIComponent(repo) + "/" + encodeURIComponent(ref) + "/" + safePath,
      headers: { "User-Agent": "Private-Luau-Vault-Gateway" },
    };
  }

  async function getResource(file) {
    const cached = cache.get(file);
    if (cached && Date.now() < cached.expiresAt) return cached;
    if (inFlight.has(file)) return inFlight.get(file);

    const task = (async () => {
      const upstream = getUpstream(file);
      const response = await fetchImpl(upstream.url, {
        method: "GET",
        headers: upstream.headers,
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        console.error(JSON.stringify({ event: "upstream_failure", status: response.status, resource: file }));
        return null;
      }
      const length = Number(response.headers.get("content-length") || 0);
      if (Number.isFinite(length) && length > LIMITS[file]) return null;
      const body = await response.text();
      const bytes = Buffer.byteLength(body, "utf8");
      if (!body.trim() || bytes > LIMITS[file]) return null;
      const value = {
        body,
        bytes,
        sha256: createHash("sha256").update(body, "utf8").digest("hex"),
        expiresAt: Date.now() + CACHE_TTL_MS,
      };
      cache.set(file, value);
      return value;
    })();

    inFlight.set(file, task);
    try {
      return await task;
    } catch (error) {
      console.error(JSON.stringify({
        event: "upstream_exception",
        resource: file,
        error: error instanceof Error ? error.name : "UnknownError",
      }));
      return null;
    } finally {
      inFlight.delete(file);
    }
  }

  async function handle(req, res) {
    const id = randomUUID();
    const startedAt = Date.now();
    let url;
    try {
      url = new URL(req.url || "/", "http://localhost");
    } catch {
      return reply(res, 400, "Bad Request", id);
    }

    if (req.method === "GET" && url.pathname === "/healthz") {
      return reply(res, 200, JSON.stringify({ ok: true, version: VERSION }), id, {
        "Content-Type": "application/json; charset=utf-8",
      });
    }
    if (!enabled) return reply(res, 404, "Not Found", id);

    const decoy = reason => {
      const limited = isLimited(req, "__decoy__", 30);
      if (!limited) {
        console.warn(JSON.stringify({
          event: "decoy_request",
          requestId: id,
          reason,
          path: url.pathname.slice(0, 120),
          method: req.method,
        }));
      }
      return reply(res, 200, TROLL_TEXT, id);
    };

    const pathSegments = url.pathname.toLowerCase().split("/");
    if (pathSegments.some(segment => segment === ".get" || segment.endsWith(".get"))) {
      return decoy("get_probe");
    }
    if (req.method !== "GET") return reply(res, 404, "Not Found", id);
    if (String(req.url || "").length > 2048) return decoy("oversized_url");

    const file = ROUTES[url.pathname];
    if (!file || !placeId) return decoy("unknown_route");

    const params = [...url.searchParams.entries()];
    if (params.length !== 1 || params[0][0] !== "placeId" || params[0][1] !== placeId) {
      return decoy("invalid_query");
    }
    if (isLimited(req, url.pathname, 90)) {
      return decoy("resource_rate_limit");
    }

    const resource = await getResource(file);
    if (!resource) {
      return reply(res, 502, "Protected resource unavailable.", id, {
        "X-Gateway-Error": "resource_unavailable",
      });
    }
    console.log(JSON.stringify({
      event: "gateway_request",
      requestId: id,
      route: url.pathname,
      status: 200,
      bytes: resource.bytes,
      elapsedMs: Date.now() - startedAt,
    }));
    return reply(res, 200, resource.body, id, {
      "X-Resource-SHA256": resource.sha256,
      "X-Resource-Bytes": String(resource.bytes),
      ETag: '"' + resource.sha256 + '"',
    });
  }

  return createServer((req, res) => {
    handle(req, res).catch(error => {
      console.error(JSON.stringify({ event: "request_failed", error: error instanceof Error ? error.name : "UnknownError" }));
      if (!res.headersSent) reply(res, 500, "Internal Server Error", randomUUID());
      else res.destroy();
    });
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = createVaultServer();
  server.listen(Number(process.env.PORT || 3000), "0.0.0.0", () => {
    console.log("Private Luau Vault Gateway v" + VERSION + " ready");
  });
}
