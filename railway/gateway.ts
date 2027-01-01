const VERSION = "4.3.0";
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
const TROLL_FACE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" role="img" aria-label="Troll face">
<rect width="320" height="320" fill="#f7f4e9"/>
<path d="M160 22C76 22 28 81 28 160c0 78 56 136 132 136s132-58 132-136C292 81 244 22 160 22Z" fill="#eee8d5" stroke="#171717" stroke-width="9" stroke-linejoin="round"/>
<path d="M53 105Q82 69 126 95M194 95Q239 68 269 105" fill="none" stroke="#171717" stroke-width="13" stroke-linecap="round"/>
<ellipse cx="99" cy="119" rx="25" ry="17" fill="#fff" stroke="#171717" stroke-width="7"/>
<ellipse cx="222" cy="119" rx="25" ry="17" fill="#fff" stroke="#171717" stroke-width="7"/>
<ellipse cx="105" cy="121" rx="8" ry="12" fill="#171717"/>
<ellipse cx="216" cy="121" rx="8" ry="12" fill="#171717"/>
<path d="M150 132q-15 20 1 28" fill="none" stroke="#171717" stroke-width="7" stroke-linecap="round"/>
<path d="M42 169Q156 111 278 168Q255 267 158 268Q70 263 42 169Z" fill="#171717" stroke="#171717" stroke-width="7" stroke-linejoin="round"/>
<path d="M56 170Q157 133 264 169L255 190Q158 176 64 194Z" fill="#fff" stroke="#171717" stroke-width="4" stroke-linejoin="round"/>
<path d="M75 188l4 25m30-31 1 34m36-36v37m37-37-2 36m36-38-5 33m32-42-8 25" stroke="#171717" stroke-width="4" stroke-linecap="round"/>
<path d="M73 216Q158 245 248 211" fill="none" stroke="#eee8d5" stroke-width="8" stroke-linecap="round"/>
</svg>`;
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
    for (const [k, v] of buckets) {
      if (now - v.startedAt >= WINDOW_MS) buckets.delete(k);
    }
  }
  return bucket.count > RATE_LIMIT;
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

    if (!ENABLED || req.method !== "GET") return reply(404, "Not Found", id);
    const trollFace = () => reply(200, TROLL_FACE_SVG, id, {
      "Content-Type": "image/svg+xml; charset=utf-8",
    });
    const file = ROUTES[url.pathname];
    if (!file || !PLACE_ID) return trollFace();

    const params = [...url.searchParams.entries()];
    if (params.length !== 1 || params[0][0] !== "placeId" || params[0][1] !== PLACE_ID) {
      return trollFace();
    }
    if (isLimited(req, url.pathname)) {
      return reply(429, "Rate limit exceeded.", id, { "Retry-After": "60", "X-Gateway-Error": "rate_limited" });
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
