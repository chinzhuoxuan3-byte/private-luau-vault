const VERSION = "5.6.0";
const DEFAULT_PLACE_ID = "138857780930989";
const WINDOW_MS = 60_000;
const DEFAULT_RATE_LIMIT = 90;
const DEFAULT_SCRIPT_RATE_LIMIT = 45;
const DECOY_RATE_LIMIT = 30;
const CACHE_TTL_MS = 10_000;

const ROUTES = Object.freeze({
  "/v1/loader": "loader.lua",
  "/v1/guard": "anti_httpspy.lua",
  "/v1/script": "vault/Austerity.lua",
});

const LIMITS = Object.freeze({
  "loader.lua": 128 * 1024,
  "anti_httpspy.lua": 512 * 1024,
  "vault/Austerity.lua": 4 * 1024 * 1024,
});

const DECOY = [
  "⠀⠀⠀⠀⠀⢀⣤⠖⠒⠒⠒⢒⡒⠒⠒⠒⠒⠒⠲⠦⠤⢤⣤⣄⣀⠀⠀⠀⠀⠀",
  "⠀⠀⠀⠀⣠⠟⠀⢀⠠⣐⢭⡐⠂⠬⠭⡁⠐⠒⠀⠀⣀⣒⣒⠐⠈⠙⢦⣄⠀⠀",
  "⠀⠀⠀⣰⠏⠀⠐⠡⠪⠂⣁⣀⣀⣀⡀⠰⠀⠀⠀⢨⠂⠀⠀⠈⢢⠀⠀⢹⠀⠀",
  "⠀⣠⣾⠿⠤⣤⡀⠤⡢⡾⠿⠿⠿⣬⣉⣷⠀⠀⢀⣨⣶⣾⡿⠿⠆⠤⠤⠌⡳⣄",
  "⣰⢫⢁⡾⠋⢹⡙⠓⠦⠤⠴⠛⠀⠀⠈⠁⠀⠀⠀⢹⡀⠀⢠⣄⣤⢶⠲⠍⡎⣾",
  "⢿⠸⠸⡇⠶⢿⡙⠳⢦⣄⣀⠐⠒⠚⣞⢛⣀⡀⠀⠀⢹⣶⢄⡀⠀⣸⡄⠠⣃⣿",
  "⠈⢷⣕⠋⠀⠘⢿⡶⣤⣧⡉⠙⠓⣶⠿⣬⣀⣀⣐⡶⠋⣀⣀⣬⢾⢻⣿⠀⣼⠃",
  "⠀⠀⠙⣦⠀⠀⠈⠳⣄⡟⠛⠿⣶⣯⣤⣀⣀⣏⣉⣙⣏⣉⣸⣧⣼⣾⣿⠀⡇⠀",
  "⠀⠀⠀⠘⢧⡀⠀⠀⠈⠳⣄⡀⣸⠃⠉⠙⢻⠻⠿⢿⡿⢿⡿⢿⢿⣿⡟⠀⣧⠀",
  "⠀⠀⠀⠀⠀⠙⢦⣐⠤⣒⠄⣉⠓⠶⠤⣤⣼⣀⣀⣼⣀⣼⣥⠿⠾⠛⠁⠀⢿⠀",
  "⠀⠀⠀⠀⠀⠀⠀⠈⠙⠦⣭⣐⠉⠴⢂⡤⠀⠐⠀⠒⠒⢀⡀⠀⠄⠁⡠⠀⢸⠀",
  "⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠙⠲⢤⣀⣀⠉⠁⠀⠀⠀⠒⠒⠒⠉⠀⢀⡾⠀",
  "⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠉⠛⠲⠦⠤⠤⠤⠤⠴⠞⠋⠀⠀"
].join("\n");


function sha256(text) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(digest =>
    [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("")
  );
}

export function createGateway(options = {}) {
  const env = options.env || (typeof Bun !== "undefined" ? Bun.env : process.env);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const logger = options.logger || console;

  const owner = String(env.GITHUB_OWNER || "chinzhuoxuan3-byte");
  const repo = String(env.GITHUB_REPO || "private-luau-vault");
  const ref = String(env.GITHUB_REF || "main");
  const token = String(env.GITHUB_TOKEN || "").trim();
  const requireToken = String(env.GITHUB_REQUIRE_TOKEN || "false").toLowerCase() === "true";
  const placeId = String(env.ALLOWED_PLACE_ID || DEFAULT_PLACE_ID);
  const enabled = String(env.SERVICE_ENABLED || "true").toLowerCase() !== "false";
  const rateLimit = Math.max(10, Math.min(600, Number(env.ROUTE_RATE_LIMIT) || DEFAULT_RATE_LIMIT));
  const scriptRateLimit = Math.max(5, Math.min(300, Number(env.SCRIPT_RATE_LIMIT) || DEFAULT_SCRIPT_RATE_LIMIT));
  const pinnedScriptRequired = String(env.PINNED_SCRIPT_PIN_REQUIRED || "true").toLowerCase() !== "false";
  const pinnedScriptSha256 = String(env.PINNED_SCRIPT_SHA256 || "").trim().toLowerCase();
  const privateStorageRequired = String(env.PRIVATE_STORAGE_REQUIRED || "false").toLowerCase() === "true";
  const storageConfigured = ["S3_ENDPOINT", "S3_BUCKET", "S3_REGION", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]
    .every(name => String(env[name] || "").trim());
  const storageClient = storageConfigured && typeof Bun !== "undefined" && typeof Bun.S3Client === "function"
    ? new Bun.S3Client({
        endpoint: env.S3_ENDPOINT,
        bucket: env.S3_BUCKET,
        region: env.S3_REGION,
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
        virtualHostedStyle: String(env.S3_VIRTUAL_HOSTED_STYLE || "true") === "true",
      })
    : null;
  let storageManifestPromise = null;

  const buckets = new Map();
  const cache = new Map();
  const pending = new Map();

  function storageKeyFor(file) {
    if (file === "loader.lua") return "runtime/loader.lua";
    if (file === "anti_httpspy.lua") return "runtime/anti_httpspy.lua";
    if (file === "vault/Austerity.lua") return "runtime/Austerity.lua";
    return null;
  }

  async function getStorageManifest() {
    if (!storageClient) return null;
    if (!storageManifestPromise) {
      storageManifestPromise = storageClient.file("runtime/manifest.json").json();
    }
    return storageManifestPromise;
  }

  function getClientAddress(request) {
    const value = request.headers.get("x-real-ip");
    return value && value.trim() ? value.trim().slice(0, 80) : "unknown";
  }

  function limited(request, route, limit) {
    const now = Date.now();
    const key = getClientAddress(request) + "|" + route;
    let bucket = buckets.get(key);

    if (!bucket || now - bucket.startedAt >= WINDOW_MS) {
      bucket = { startedAt: now, count: 0 };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    if (buckets.size > 6000) {
      for (const [entry, value] of buckets) {
        if (now - value.startedAt >= WINDOW_MS) buckets.delete(entry);
      }
      while (buckets.size > 6000) {
        const oldest = buckets.keys().next().value;
        if (oldest === undefined) break;
        buckets.delete(oldest);
      }
    }

    return bucket.count > limit;
  }

  function response(body, status = 200, extra = {}) {
    const requestId = crypto.randomUUID();
    return new Response(body, {
      status,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
        "X-Request-ID": requestId,
        ...extra,
      },
    });
  }

  function userAgentClass(request) {
    const value = String(request.headers.get("user-agent") || "").toLowerCase();
    if (!value) return "missing";
    if (/roblox/.test(value)) return "roblox";
    if (/executor|delta|wave|arceus|fluxus|codex/.test(value)) return "executor_like";
    if (/mozilla|chrome|safari|firefox|edge/.test(value)) return "browser";
    return "other";
  }

  function decoy(reason, request) {
    const url = new URL(request.url);
    const eventId = crypto.randomUUID();
    if (!limited(request, "__decoy__", DECOY_RATE_LIMIT)) {
      logger.warn(JSON.stringify({
        event: "decoy_request",
        eventId,
        timestamp: new Date().toISOString(),
        reason,
        method: String(request.method || "unknown").slice(0, 12),
        path: url.pathname.replace(/[^a-zA-Z0-9/_.-]/g, "_").slice(0, 120),
        placeIdSupplied: url.searchParams.has("placeId"),
        placeIdMatches: url.searchParams.getAll("placeId").length === 1 &&
          url.searchParams.get("placeId") === placeId,
        queryKeyCount: [...url.searchParams.keys()].length,
        userAgentClass: userAgentClass(request),
      }));
    }
    return response(DECOY, 404, {
      "X-Gateway-Result": "decoy",
      "X-Request-ID": eventId,
    });
  }

  function upstreamFor(file) {
    const safePath = file.split("/").map(encodeURIComponent).join("/");

    if (token) {
      return {
        url: "https://api.github.com/repos/" +
          encodeURIComponent(owner) + "/" +
          encodeURIComponent(repo) + "/contents/" +
          safePath + "?ref=" + encodeURIComponent(ref),
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/vnd.github.raw+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "Private-Luau-Vault-Gateway",
        },
      };
    }

    if (requireToken) return null;

    return {
      url: "https://raw.githubusercontent.com/" +
        encodeURIComponent(owner) + "/" +
        encodeURIComponent(repo) + "/" +
        encodeURIComponent(ref) + "/" + safePath,
      headers: { "User-Agent": "Private-Luau-Vault-Gateway" },
    };
  }

  async function getResource(file) {
    const cached = cache.get(file);
    if (cached && Date.now() < cached.expiresAt) return cached;
    if (pending.has(file)) return pending.get(file);

    const task = (async () => {
      let body;

      if (storageClient) {
        const key = storageKeyFor(file);
        if (!key) return null;

        const manifest = await getStorageManifest();
        const entry = Array.isArray(manifest?.files)
          ? manifest.files.find(item => item.key === key)
          : null;
        if (!entry || !Number.isSafeInteger(entry.bytes) || !/^[a-f0-9]{64}$/.test(String(entry.sha256 || ""))) {
          logger.error(JSON.stringify({ event: "private_storage_manifest_invalid", resource: file }));
          return null;
        }

        body = await storageClient.file(key).text();
        const storedBytes = new TextEncoder().encode(body).length;
        const storedDigest = await sha256(body);
        if (storedBytes !== entry.bytes || storedDigest !== entry.sha256) {
          logger.error(JSON.stringify({ event: "private_storage_integrity_failure", resource: file }));
          return null;
        }
      } else {
        if (privateStorageRequired) {
          logger.error(JSON.stringify({ event: "private_storage_required_but_unavailable", resource: file }));
          return null;
        }

        const upstream = upstreamFor(file);
        if (!upstream) return null;

        const result = await fetchImpl(upstream.url, {
          method: "GET",
          headers: upstream.headers,
          signal: AbortSignal.timeout(8_000),
        });

        if (!result.ok) {
          logger.error(JSON.stringify({
            event: "upstream_failure",
            status: result.status,
            resource: file,
          }));
          return null;
        }

        const contentType = String(result.headers.get("content-type") || "").toLowerCase();
        if (contentType.includes("text/html") || contentType.includes("application/json")) {
          logger.error(JSON.stringify({ event: "invalid_upstream_content_type", resource: file }));
          return null;
        }

        const declaredLengthHeader = result.headers.get("content-length");
        const declaredLength = declaredLengthHeader === null ? null : Number(declaredLengthHeader);
        if (declaredLength !== null &&
          (!Number.isFinite(declaredLength) || declaredLength < 1 || declaredLength > LIMITS[file])) {
          logger.error(JSON.stringify({ event: "invalid_upstream_length", resource: file }));
          return null;
        }

        body = await result.text();
      }

      const bytes = new TextEncoder().encode(body).length;
      const inspected = body.replace(/^\uFEFF/, "").trimStart();

      if (
        !body.trim() ||
        bytes > LIMITS[file] ||
        body.includes("\0") ||
        /^(?:<!doctype\s+html\b|<html\b|<head\b|404:\s*not found\b)/i.test(inspected)
      ) {
        logger.error(JSON.stringify({ event: "invalid_upstream_body", resource: file, bytes }));
        return null;
      }

      const digest = await sha256(body);
      if (file === "vault/Austerity.lua") {
        if (pinnedScriptRequired && !/^[a-f0-9]{64}$/.test(pinnedScriptSha256)) {
          logger.error(JSON.stringify({ event: "script_pin_missing_or_invalid" }));
          return null;
        }
        if (pinnedScriptSha256 && digest !== pinnedScriptSha256) {
          logger.error(JSON.stringify({ event: "script_pin_mismatch", resource: file }));
          return null;
        }
      }
      const item = {
        body,
        bytes,
        sha256: digest,
        expiresAt: Date.now() + CACHE_TTL_MS,
      };
      cache.set(file, item);
      return item;
    })();

    pending.set(file, task);
    try {
      return await task;
    } catch (error) {
      logger.error(JSON.stringify({
        event: "upstream_exception",
        resource: file,
        error: error instanceof Error ? error.name : "UnknownError",
      }));
      return null;
    } finally {
      pending.delete(file);
    }
  }

  return async function handle(request) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/healthz") {
      return new Response("ok", {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    if (!enabled) return response("Not Found", 404);
    if (url.href.length > 2048) return decoy("oversized_url", request);

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(url.pathname).toLowerCase();
    } catch {
      return decoy("invalid_path_encoding", request);
    }

    if (decodedPath.includes(".get")) return decoy("get_probe", request);
    if (request.method !== "GET") return decoy("non_get_method", request);

    const file = ROUTES[url.pathname];
    if (!file) return decoy("unknown_route", request);

    const params = [...url.searchParams.entries()];
    if (
      params.length !== 1 ||
      params[0][0] !== "placeId" ||
      params[0][1] !== placeId
    ) {
      return decoy("invalid_place_id", request);
    }

    const routeLimit = url.pathname === "/v1/script" ? scriptRateLimit : rateLimit;
    if (limited(request, url.pathname, routeLimit)) {
      return response("Too Many Requests", 429, {
        "Retry-After": "60",
        "X-RateLimit-Limit": String(routeLimit),
        "X-Gateway-Result": "rate_limited",
      });
    }

    const startedAt = Date.now();
    const item = await getResource(file);

    if (!item) {
      return response("Protected resource unavailable.", 502, {
        "X-Gateway-Error": "resource_unavailable",
      });
    }

    logger.log(JSON.stringify({
      event: "gateway_request",
      route: url.pathname,
      status: 200,
      bytes: item.bytes,
      elapsedMs: Date.now() - startedAt,
    }));

    return response(item.body, 200, {
      "X-Resource-SHA256": item.sha256,
      "X-Resource-Bytes": String(item.bytes),
      ETag: '"' + item.sha256 + '"',
      "X-Gateway-Result": "ok",
    });
  };
}

export default createGateway();