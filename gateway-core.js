const VERSION = "5.0.0";
const PLACE_ID = "138857780930989";
const WINDOW_MS = 60_000;
const RATE_LIMIT = 90;
const CACHE_TTL_MS = 8_000;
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
const DECOY = "⠀⠀⠀⠀⠀⢀⣤⠖⠒⠒⠒⢒⡒⠒⠒⠒⠒⠒⠒⠲⦦⣤⣄⣀⠀⠀⠀⠀⠀\n" +
"⠀⠀⠀⠀⣠⠟⠀⢀⠠⣐⢭⡐⠂⠬⠭⡁⠐⠒⠀⠀⣀⣒⣒⠐⠈⠙⢦⣄⠀⠀\n" +
"⠀⠀⠀⣰⠏⠀⠐⠡⠪⠂⣁⣀⣀⣀⡀⠰⠀⠀⠀⢨⠂⠀⠀⠈⢢⠀⠀⢹⠀⠀\n" +
"⠀⣠⣾⠿⠤⣤⡀⠤⡢⡾⠿⠿⠿⣬⣉⣷⠀⠀⢀⣨⣶⣾⡿⠿⠆⠤⠤⠌⡳⣄\n" +
"⣰⢫⢁⡾⠋⢹⡙⠓⠦⠤⠴⠛⠀⠀⠈⠁⠀⠀⠀⢹⡀⠀⢠⣄⣤⢶⠲⠍⡎⣾\n" +
"⢿⠸⠸⡇⠶⢿⡙⠳⢦⣄⣀⠐⠒⠚⣞⢛⣀⡀⠀⠀⢹⣶⢄⡀⠀⣸⡄⠠⣃⣿\n" +
"⠈⢷⣕⠋⠀⠘⢿⡶⣤⣧⡉⠙⠓⣶⠿⣬⣀⣀⣐⡶⠋⣀⣀⣬⢾⢻⣿⠀⣼⠃\n" +
"⠀⠀⠙⣦⠀⠀⠈⠳⣄⡟⠛⠿⣶⣯⣤⣀⣀⣏⣉⣙⣏⣉⣸⣧⣼⣾⣿⠀⡇⠀\n" +
"⠀⠀⠀⠘⢧⡀⠀⠀⠈⠳⣄⡀⣸⠃⠉⠙⢻⠻⠿⢿⡿⢿⡿⢿⢿⣿⡟⠀⣧⠀\n" +
"⠀⠀⠀⠀⠀⠙⢦⣐⠤⣒⠄⣉⠓⠶⠤⣤⣼⣀⣀⣼⣀⣼⣥⠿⠾⠛⠁⠀⢿⠀\n" +
"⠀⠀⠀⠀⠀⠀⠀⠈⠙⠦⣭⣐⠉⠴⢂⡤⠀⠐⠀⠒⠒⢀⡀⠀⠄⠁⡠⠀⢸⠀\n" +
"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠙⠲⢤⣀⣀⠉⠁⠀⠀⠀⠒⒒⒒⠉⠀⢀⡾⠀\n" +
"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠉⠛⠲⠦⠤⠤⠤⠤⠴⠞⠋⠀⠀";

function parseHashes(value) {
  return String(value || "").split(",").map(item => item.trim().toLowerCase()).filter(item => /^[a-f0-9]{64}$/.test(item));
}

function equalConstantTime(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function authorize(request, hashes) {
  if (!hashes.length) return false;
  const token = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get("authorization") || "")?.[1];
  if (!token) return false;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token.toLowerCase()));
  const actual = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
  return hashes.some(expected => equalConstantTime(actual, expected));
}

export function createGateway(options = {}) {
  const env = options.env || (typeof Bun !== "undefined" ? Bun.env : process.env);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const hashes = parseHashes(env.VAULT_LICENSE_HASHES);
  const owner = String(env.GITHUB_OWNER || "chinzhuoxuan3-byte");
  const repo = String(env.GITHUB_REPO || "private-luau-vault");
  const ref = String(env.GITHUB_REF || "main");
  const token = String(env.GITHUB_TOKEN || "");
  const placeId = String(env.ALLOWED_PLACE_ID || PLACE_ID);
  const enabled = env.SERVICE_ENABLED !== "false";
  const buckets = new Map();
  const cache = new Map();
  const pending = new Map();

  function response(body, status = 200, extra = {}) {
    return new Response(body, { status, headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      "Pragma": "no-cache", "Expires": "0", "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "X-Gateway-Version": VERSION, ...extra,
    }});
  }

  function limited(request, route, limit = RATE_LIMIT) {
    const forwarded = request.headers.get("cf-connecting-ip") || request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for") || "unknown";
    const key = forwarded.slice(0, 80) + "|" + route;
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || now - bucket.start >= WINDOW_MS) bucket = { start: now, count: 0 };
    bucket.count++;
    buckets.set(key, bucket);
    if (buckets.size > 6000) for (const [k, v] of buckets) if (now - v.start >= WINDOW_MS) buckets.delete(k);
    return bucket.count > limit;
  }

  async function resource(file) {
    const cached = cache.get(file);
    if (cached && cached.expires > Date.now()) return cached;
    if (pending.has(file)) return pending.get(file);
    const task = (async () => {
      const path = file.split("/").map(encodeURIComponent).join("/");
      if (!token) return null;
      const url = "https://api.github.com/repos/" + encodeURIComponent(owner) + "/" + encodeURIComponent(repo) + "/contents/" + path + "?ref=" + encodeURIComponent(ref);
      const headers = {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github.raw+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Private-Luau-Vault-Gateway",
      };
      const upstream = await fetchImpl(url, { headers, signal: AbortSignal.timeout(8000) });
      if (!upstream.ok) return null;
      const length = Number(upstream.headers.get("content-length") || 0);
      if (length > LIMITS[file]) return null;
      const body = await upstream.text();
      const bytes = new TextEncoder().encode(body).length;
      if (!body.trim() || bytes > LIMITS[file]) return null;
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
      const sha256 = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
      const value = { body, bytes, sha256, expires: Date.now() + CACHE_TTL_MS };
      cache.set(file, value);
      return value;
    })();
    pending.set(file, task);
    try { return await task; } catch { return null; } finally { pending.delete(file); }
  }

  return async function handle(request) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/healthz") {
      return new Response(JSON.stringify({ ok: true, version: VERSION, enabled }), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    if (!enabled) return response("Not Found", 404);
    const decoy = reason => {
      if (!limited(request, "__decoy__", 30)) console.warn(JSON.stringify({ event: "decoy_request", reason, path: url.pathname }));
      return response(DECOY);
    };
    const segments = url.pathname.toLowerCase().split("/");
    if (segments.some(segment => segment === ".get" || segment.endsWith(".get"))) return decoy("get_probe");
    if (request.method !== "GET") return response("Not Found", 404);
    if (url.href.length > 2048) return decoy("oversized_url");
    const file = ROUTES[url.pathname];
    if (!file) return decoy("unknown_route");
    const params = [...url.searchParams.entries()];
    if (url.pathname === "/v1/loader") {
      if (params.length !== 1 || params[0][0] !== "placeId" || params[0][1] !== placeId) return decoy("invalid_loader_query");
    } else if (params.length || !(await authorize(request, hashes))) {
      return decoy("license_auth_failed");
    }
    if (limited(request, url.pathname)) return decoy("resource_rate_limit");
    const started = Date.now();
    const item = await resource(file);
    if (!item) return response("Protected resource unavailable.", 502, { "X-Gateway-Error": "resource_unavailable" });
    console.log(JSON.stringify({ event: "gateway_request", route: url.pathname, bytes: item.bytes, elapsedMs: Date.now() - started }));
    return response(item.body, 200, {
      "X-Resource-SHA256": item.sha256,
      "X-Resource-Bytes": String(item.bytes),
      ETag: '"' + item.sha256 + '"',
    });
  };
}

export default createGateway();
