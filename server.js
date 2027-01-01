import { createServer } from "node:http";

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_PLACE_ID = String(process.env.ALLOWED_PLACE_ID || "");
const GITHUB_OWNER = process.env.GITHUB_OWNER || "chinzhuoxuan3-byte";
const GITHUB_REPO = process.env.GITHUB_REPO || "private-luau-vault";
const GITHUB_REF = process.env.GITHUB_REF || "main";
const SCRIPT_PATH = process.env.SCRIPT_PATH || "vault/Austerity.lua";
const GUARD_PATH = process.env.GUARD_PATH || "anti_httpspy.lua";
const SERVICE_ENABLED = () => process.env.SERVICE_ENABLED !== "false";
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 20;
const CACHE_TTL_MS = 15_000;
const MAX_SOURCE_BYTES = 4 * 1024 * 1024;
const MAX_GUARD_BYTES = 512 * 1024;

const rateBuckets = new Map();
const fileCache = new Map();
const fileFetchInFlight = new Map();

function send(res, status, body = "Not Found", contentType = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": contentType,
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    "Pragma": "no-cache",
    "Expires": "0",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  });
  res.end(body);
}

function notFound(res) {
  send(res, 404, "Not Found");
}

function clientAddress(req) {
  const raw =
    req.headers["cf-connecting-ip"] ||
    req.headers["x-real-ip"] ||
    req.headers["x-forwarded-for"] ||
    req.socket.remoteAddress ||
    "unknown";

  return String(raw).split(",")[0].trim().slice(0, 80) || "unknown";
}

function isRateLimited(req) {
  const now = Date.now();
  const key = clientAddress(req);
  let bucket = rateBuckets.get(key);

  if (!bucket || now - bucket.startedAt >= RATE_WINDOW_MS) {
    bucket = { startedAt: now, count: 0 };
    rateBuckets.set(key, bucket);
  }

  bucket.count += 1;

  if (rateBuckets.size > 3000) {
    for (const [ip, item] of rateBuckets) {
      if (now - item.startedAt >= RATE_WINDOW_MS) rateBuckets.delete(ip);
    }
  }

  return bucket.count > RATE_LIMIT;
}

function githubFileUrl(path) {
  const safePath = path
    .split("/")
    .filter(Boolean)
    .map(encodeURIComponent)
    .join("/");

  return `https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(GITHUB_REPO)}/contents/${safePath}?ref=${encodeURIComponent(GITHUB_REF)}`;
}

async function readRepoFile(path, maxBytes) {
  const now = Date.now();
  const cached = fileCache.get(path);

  if (cached?.value && now < cached.expiresAt) {
    return cached.value;
  }

  const pending = fileFetchInFlight.get(path);
  if (pending) return pending;

  const fetchTask = (async () => {
    const token = process.env.GITHUB_TOKEN;
    if (!token) return null;

    const response = await fetch(githubFileUrl(path), {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${token}`,
        "Accept": "application/vnd.github.raw+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "YS-Hub-Protection-Layer",
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      console.error("Protected file fetch failed:", response.status);
      return null;
    }

    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > maxBytes) return null;

    const content = await response.text();
    if (!content || Buffer.byteLength(content, "utf8") > maxBytes) return null;

    fileCache.set(path, {
      value: content,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return content;
  })();

  fileFetchInFlight.set(path, fetchTask);

  try {
    return await fetchTask;
  } catch (error) {
    console.error("Protected file fetch error:", error?.name || "UnknownError");
    return null;
  } finally {
    fileFetchInFlight.delete(path);
  }
}

const routes = {
  "/v1/script": { path: SCRIPT_PATH, maxBytes: MAX_SOURCE_BYTES },
  "/v1/guard": { path: GUARD_PATH, maxBytes: MAX_GUARD_BYTES },
};

const server = createServer(async (req, res) => {
  let url;

  try {
    url = new URL(req.url || "/", "http://localhost");
  } catch {
    return notFound(res);
  }

  if (req.method === "GET" && url.pathname === "/healthz") {
    return send(res, 200, JSON.stringify({ ok: true }), "application/json; charset=utf-8");
  }

  const route = routes[url.pathname];
  if (req.method !== "GET" || !route) return notFound(res);
  if (!SERVICE_ENABLED()) return notFound(res);
  if (!ALLOWED_PLACE_ID) return notFound(res);

  const params = [...url.searchParams.entries()];
  if (
    params.length !== 1 ||
    params[0][0] !== "placeId" ||
    params[0][1] !== ALLOWED_PLACE_ID
  ) {
    return notFound(res);
  }

  if (isRateLimited(req)) return notFound(res);

  const content = await readRepoFile(route.path, route.maxBytes);
  if (!content) return notFound(res);

  return send(res, 200, content, "text/plain; charset=utf-8");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("YS-Hub Protection Layer listening on port " + PORT);
});
