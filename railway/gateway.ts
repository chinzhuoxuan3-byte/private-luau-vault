const VERSION = "4.4.0";
const WINDOW_MS = 60_000;
const RATE_LIMIT = 90;
const CACHE_TTL_MS = 8_000;
const LIMITS = {
  "loader.lua": 128 * 1024,
  "anti_httpspy.lua": 512 * 1024,
  "vault/Austerity.lua": 4 * 1024 * 1024,
};
const ROUTES = {
  "/v1/loader": "loader.lua",
  "/v1/guard": "anti_httpspy.lua",
  "/v1/script": "vault/Austerity.lua",
};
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
const OWNER = Bun.env.GITHUB_OWNER || "chinzhuoxuan3-byte";
const REPO = Bun.env.GITHUB_REPO || "private-luau-vault";
const REF = Bun.env.GITHUB_REF || "main";
const TOKEN = Bun.env.GITHUB_TOKEN || "";
const PLACE_ID = Bun.env.ALLOWED_PLACE_ID || "138857780930989";
const ENABLED = Bun.env.SERVICE_ENABLED !== "false";
const buckets = new Map();
const cache = new Map();
const inFlight = new Map();

function reply(status, body = "Not Found", id = crypto.randomUUID(), extra = {}) {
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
      "X-Request-ID": id,
      "X-Gateway-Version": VERSION,
      ...extra,
    },
  });
}

function clientAddress(req) {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf.slice(0, 80);
  const real = req.headers.get("x-real-ip");
  if (real) return real.slice(0, 80);
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const chain = forwarded.split(",").map(v => v.trim()).filter(Boolean);
    if (chain.length) return chain[chain.length - 1].slice(0, 80);
  }
  return "unknown";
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
  if (TOKEN) {
    return {
      url: "https://api.github.com/repos/" + encodeURIComponent(OWNER) + "/" +
        encodeURIComponent(REPO) + "/contents/" + safePath + "?ref=" + encodeURIComponent(REF),
      headers: {
        Authorization: "Bearer " + TOKEN,
        Accept: "application/vnd.github.raw+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Private-Luau-Vault-Gateway",
      },
    };
  }
  return {
    url: "https://raw.githubusercontent.com/" + encodeURIComponent(OWNER) + "/" +
      encodeURIComponent(REPO) + "/" + encodeURIComponent(REF) + "/" + safePath,
    headers: { "User-Agent": "Private-Luau-Vault-Gateway" },
  };
}

async function getResource(file) {
  const cached = cache.get(file);
  if (cached && Date.now() < cached.expiresAt) return cached;
  if (inFlight.has(file)) return inFlight.get(file);

  const task = (async () => {
    const upstream = getUpstream(file);
    const response = await fetch(upstream.url, {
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
    const bytes = new TextEncoder().encode(body).length;
    if (!body.trim() || bytes > LIMITS[file]) return null;

    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
    const sha256 = Array.from(new Uint8Array(digest), v => v.toString(16).padStart(2, "0")).join("");
    const value = { body, bytes, sha256, expiresAt: Date.now() + CACHE_TTL_MS };
    cache.set(file, value);
    return value;
  })();

  inFlight.set(file, task);
  try {
    return await task;
  } catch (error) {
    console.error(JSON.stringify({ event: "upstream_exception", resource: file, error: error instanceof Error ? error.name : "UnknownError" }));
    return null;
  } finally {
    inFlight.delete(file);
  }
}

export default {
  async fetch(req) {
    const id = crypto.randomUUID();
    const url = new URL(req.url);

    if (req.method === "GET" && url.pathname === "/healthz") {
      return new Response(JSON.stringify({ ok: true, version: VERSION, enabled: ENABLED }), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }

    if (!ENABLED) return reply(404, "Not Found", id);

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
      return reply(200, TROLL_TEXT, id);
    };

    const pathSegments = url.pathname.toLowerCase().split("/");
    if (pathSegments.some(segment => segment === ".get" || segment.endsWith(".get"))) {
      return decoy("get_probe");
    }
    if (req.method !== "GET") return reply(404, "Not Found", id);
    if (url.href.length > 2048) return decoy("oversized_url");

    const file = ROUTES[url.pathname];
    if (!file || !PLACE_ID) return decoy("unknown_route");

    const params = [...url.searchParams.entries()];
    if (params.length !== 1 || params[0][0] !== "placeId" || params[0][1] !== PLACE_ID) {
      return decoy("invalid_query");
    }
    if (isLimited(req, url.pathname, 90)) {
      return decoy("resource_rate_limit");
    }

    const startedAt = Date.now();
    const resource = await getResource(file);
    if (!resource) return reply(502, "Protected resource unavailable.", id, { "X-Gateway-Error": "resource_unavailable" });

    console.log(JSON.stringify({
      event: "gateway_request",
      requestId: id,
      route: url.pathname,
      status: 200,
      bytes: resource.bytes,
      elapsedMs: Date.now() - startedAt,
    }));

    return reply(200, resource.body, id, {
      "X-Resource-SHA256": resource.sha256,
      "X-Resource-Bytes": String(resource.bytes),
      ETag: '"' + resource.sha256 + '"',
    });
  },
};
