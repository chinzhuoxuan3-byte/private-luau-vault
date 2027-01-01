const DEFAULT_PLACE_ID = "138857780930989";
const MANIFEST_KEY = "runtime/manifest.json";
const CACHE_TTL_MS = 10_000;
const MAX_MANIFEST_BYTES = 64 * 1024;

const ROUTES = Object.freeze({
  "/v1/loader": { key: "runtime/loader.lua", maxBytes: 128 * 1024 },
  "/v1/guard": { key: "runtime/anti_httpspy.lua", maxBytes: 512 * 1024 },
  "/v1/script": { key: "runtime/Austerity.lua", maxBytes: 4 * 1024 * 1024 },
});

const DECOY = [
  "⠀⠀⠀⠀⠀⢀⣤⠖⠒⠒⠒⢒⡒⠒⠒⠒⠒⠒⠲⦤⠤⢤⣤⣄⣀⠀⠀⠀⠀⠀",
  "⠀⠀⠀⠀⣠⠟⠀⢀⠠⣐⢭⡐⠂⠬⠭⡁⠐⠒⠀⠀⣀⣒⣒⠐⠈⢦⣄⠀⠀",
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

const decoder = new TextDecoder("utf-8", { fatal: true });

function toHex(bytes) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(bytes, cryptoApi) {
  const digest = await cryptoApi.subtle.digest("SHA-256", bytes);
  return toHex(new Uint8Array(digest));
}

function isDigest(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

export function createGateway(options = {}) {
  const env = options.env || {};
  const cryptoApi = options.crypto || globalThis.crypto;
  const bucket = env.VAULT_BUCKET;
  const enabled = String(env.SERVICE_ENABLED || "true").toLowerCase() !== "false";
  const placeId = String(env.ALLOWED_PLACE_ID || DEFAULT_PLACE_ID);
  const pinRequired = String(env.PINNED_SCRIPT_PIN_REQUIRED || "true").toLowerCase() !== "false";
  const pinnedDigest = String(env.PINNED_SCRIPT_SHA256 || "").trim().toLowerCase();

  let manifestCache = null;
  let manifestExpiresAt = 0;
  let manifestPending = null;

  const resourceCache = new Map();
  const resourcePending = new Map();
  const localRateWindows = new Map();

  function makeResponse(body, status = 200, extraHeaders = {}) {
    const requestId = cryptoApi.randomUUID();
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
        ...extraHeaders,
      },
    });
  }

  function clientKey(request) {
    const ip = String(request.headers.get("cf-connecting-ip") || "unknown").trim();
    return ip.slice(0, 80) || "unknown";
  }

  async function rateLimited(bindingName, request, routeKey, fallbackLimit) {
    const key = clientKey(request) + "|" + routeKey;
    const binding = env[bindingName];

    if (binding && typeof binding.limit === "function") {
      const result = await binding.limit({ key });
      return !result || result.success !== true;
    }

    const now = Date.now();
    let entry = localRateWindows.get(key);
    if (!entry || now - entry.startedAt >= 60_000) {
      entry = { startedAt: now, count: 0 };
      localRateWindows.set(key, entry);
    }
    entry.count += 1;

    if (localRateWindows.size > 6000) {
      for (const [storedKey, value] of localRateWindows) {
        if (now - value.startedAt >= 60_000) localRateWindows.delete(storedKey);
      }
      while (localRateWindows.size > 6000) {
        const oldest = localRateWindows.keys().next().value;
        if (oldest === undefined) break;
        localRateWindows.delete(oldest);
      }
    }
    return entry.count > fallbackLimit;
  }

  async function decoy(reason, request) {
    try {
      await rateLimited("DECOY_LIMITER", request, "__decoy__", 30);
    } catch {
      // Invalid requests still receive the same inert response if the limiter is unavailable.
    }
    return makeResponse(DECOY, 404, { "X-Gateway-Result": "decoy" });
  }

  async function getManifest() {
    if (manifestCache && Date.now() < manifestExpiresAt) return manifestCache;
    if (manifestPending) return manifestPending;

    manifestPending = (async () => {
      if (!bucket || typeof bucket.get !== "function") throw new Error("storage_unavailable");
      const object = await bucket.get(MANIFEST_KEY);
      if (!object || !Number.isSafeInteger(object.size) || object.size < 1 || object.size > MAX_MANIFEST_BYTES) {
        throw new Error("manifest_unavailable");
      }

      const bytes = new Uint8Array(await object.arrayBuffer());
      if (bytes.length !== object.size) throw new Error("manifest_size_mismatch");

      const parsed = JSON.parse(decoder.decode(bytes));
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.files)) {
        throw new Error("manifest_invalid");
      }

      const entries = new Map();
      for (const item of parsed.files) {
        if (!item || typeof item.key !== "string" ||
            !Number.isSafeInteger(item.bytes) || item.bytes < 1 || !isDigest(item.sha256) ||
            entries.has(item.key)) {
          throw new Error("manifest_entry_invalid");
        }
        entries.set(item.key, { bytes: item.bytes, sha256: item.sha256 });
      }

      manifestCache = entries;
      manifestExpiresAt = Date.now() + CACHE_TTL_MS;
      return entries;
    })();

    try {
      return await manifestPending;
    } catch (error) {
      manifestCache = null;
      manifestExpiresAt = 0;
      throw error;
    } finally {
      manifestPending = null;
    }
  }

  async function getResource(route) {
    const cached = resourceCache.get(route.key);
    if (cached && Date.now() < cached.expiresAt) return cached;
    if (resourcePending.has(route.key)) return resourcePending.get(route.key);

    const pending = (async () => {
      const manifest = await getManifest();
      const entry = manifest.get(route.key);
      if (!entry || entry.bytes > route.maxBytes) throw new Error("resource_not_in_manifest");

      if (route.key === "runtime/Austerity.lua" && pinRequired) {
        if (!isDigest(pinnedDigest) || pinnedDigest !== entry.sha256) {
          throw new Error("script_pin_mismatch");
        }
      }

      const object = await bucket.get(route.key);
      if (!object || object.size !== entry.bytes || object.size > route.maxBytes) {
        throw new Error("resource_size_invalid");
      }

      const bytes = new Uint8Array(await object.arrayBuffer());
      if (bytes.length !== entry.bytes) throw new Error("resource_size_mismatch");

      const actualDigest = await sha256(bytes, cryptoApi);
      if (actualDigest !== entry.sha256) throw new Error("resource_digest_mismatch");

      const body = decoder.decode(bytes);
      const inspected = body.replace(/^\uFEFF/, "").trimStart();
      if (!body.trim() || body.includes("\0") ||
          /^(?:<!doctype\s+html\b|<html\b|<head\b|404:\s*not found\b)/i.test(inspected)) {
        throw new Error("resource_content_invalid");
      }

      const item = {
        body,
        bytes: bytes.length,
        sha256: actualDigest,
        expiresAt: Date.now() + CACHE_TTL_MS,
      };
      resourceCache.set(route.key, item);
      return item;
    })();

    resourcePending.set(route.key, pending);
    try {
      return await pending;
    } finally {
      resourcePending.delete(route.key);
    }
  }

  return async function handle(request) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/healthz") {
      const healthy = enabled && bucket && typeof bucket.get === "function";
      return new Response(healthy ? "ok" : "unavailable", {
        status: healthy ? 200 : 503,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    if (!enabled) return makeResponse("Not Found", 404);
    if (url.href.length > 2048) return decoy("oversized_url", request);

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(url.pathname).toLowerCase();
    } catch {
      return decoy("invalid_path_encoding", request);
    }

    if (decodedPath.includes(".get")) return decoy("get_probe", request);
    if (request.method !== "GET") return decoy("non_get_method", request);

    const route = ROUTES[url.pathname];
    if (!route) return decoy("unknown_route", request);

    const params = [...url.searchParams.entries()];
    if (params.length !== 1 || params[0][0] !== "placeId" || params[0][1] !== placeId) {
      return decoy("invalid_place_id", request);
    }

    const isScript = url.pathname === "/v1/script";
    const limiterName = isScript ? "SCRIPT_LIMITER" : "ROUTE_LIMITER";
    const fallbackLimit = isScript ? 45 : 90;
    try {
      if (await rateLimited(limiterName, request, url.pathname, fallbackLimit)) {
        return makeResponse("Too Many Requests", 429, {
          "Retry-After": "60",
          "X-Gateway-Result": "rate_limited",
        });
      }
    } catch {
      return makeResponse("Protected resource unavailable.", 502, {
        "X-Gateway-Error": "rate_limiter_unavailable",
      });
    }

    const startedAt = Date.now();
    try {
      const item = await getResource(route);
      console.info(JSON.stringify({
        event: "gateway_request",
        route: url.pathname,
        status: 200,
        bytes: item.bytes,
        elapsedMs: Date.now() - startedAt,
      }));
      return makeResponse(item.body, 200, {
        "X-Resource-SHA256": item.sha256,
        "X-Resource-Bytes": String(item.bytes),
        ETag: '"' + item.sha256 + '"',
        "X-Gateway-Result": "ok",
      });
    } catch (error) {
      console.error(JSON.stringify({
        event: "protected_resource_unavailable",
        route: url.pathname,
        reason: error instanceof Error ? error.message.slice(0, 80) : "unknown",
      }));
      return makeResponse("Protected resource unavailable.", 502, {
        "X-Gateway-Error": "resource_unavailable",
      });
    }
  };
}

const handlers = new WeakMap();

export default {
  fetch(request, env) {
    let handler = handlers.get(env);
    if (!handler) {
      handler = createGateway({ env });
      handlers.set(env, handler);
    }
    return handler(request);
  },
};
