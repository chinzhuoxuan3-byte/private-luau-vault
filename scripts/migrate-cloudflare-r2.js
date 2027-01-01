import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ACCOUNT_ID = required("CLOUDFLARE_ACCOUNT_ID");
const API_TOKEN = required("CLOUDFLARE_API_TOKEN");
const BUCKET_NAME = String(process.env.R2_BUCKET_NAME || "private-luau-vault-runtime").trim();
const PINNED_SCRIPT_SHA256 = String(process.env.PINNED_SCRIPT_SHA256 || "").trim().toLowerCase();
const API_BASE = "https://api.cloudflare.com/client/v4";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_KEY = "runtime/manifest.json";

const SOURCE_FILES = [
  { path: "loader.lua", key: "runtime/loader.lua", maxBytes: 128 * 1024 },
  { path: "anti_httpspy.lua", key: "runtime/anti_httpspy.lua", maxBytes: 512 * 1024 },
  { path: "vault/Austerity.lua", key: "runtime/Austerity.lua", maxBytes: 4 * 1024 * 1024 },
];

function required(name) {
  const value = String(process.env[name] || "").trim();
  if (!value) throw new Error("missing_" + name.toLowerCase());
  return value;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function objectUrl(key) {
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  return API_BASE + "/accounts/" + encodeURIComponent(ACCOUNT_ID) +
    "/r2/buckets/" + encodeURIComponent(BUCKET_NAME) + "/objects/" + encodedKey;
}

async function apiRequest(url, init = {}) {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: "Bearer " + API_TOKEN,
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error("cloudflare_api_http_" + response.status + ":" + detail.slice(0, 180));
  }
  return response;
}

async function apiJson(url, init) {
  const response = await apiRequest(url, init);
  const payload = await response.json();
  if (!payload || payload.success !== true) {
    const message = Array.isArray(payload?.errors)
      ? payload.errors.map((item) => item.message).join("; ").slice(0, 180)
      : "unknown_api_error";
    throw new Error("cloudflare_api_error:" + message);
  }
  return payload;
}

async function ensureBucket() {
  let cursor = "";
  do {
    const query = new URLSearchParams({ per_page: "1000" });
    if (cursor) query.set("cursor", cursor);
    const payload = await apiJson(
      API_BASE + "/accounts/" + encodeURIComponent(ACCOUNT_ID) + "/r2/buckets?" + query
    );
    const buckets = payload.result?.buckets || [];
    if (buckets.some((bucket) => bucket.name === BUCKET_NAME)) {
      console.info(JSON.stringify({ event: "r2_bucket_ready", bucket: BUCKET_NAME }));
      return;
    }
    cursor = String(payload.result_info?.cursor || "");
  } while (cursor);

  const created = await apiJson(
    API_BASE + "/accounts/" + encodeURIComponent(ACCOUNT_ID) + "/r2/buckets",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: BUCKET_NAME,
        locationHint: "apac",
        storageClass: "Standard",
      }),
    }
  );

  if (created.result?.name !== BUCKET_NAME) {
    throw new Error("r2_bucket_create_verification_failed");
  }
  console.info(JSON.stringify({ event: "r2_bucket_created", bucket: BUCKET_NAME }));
}

async function loadSources() {
  if (!/^[a-f0-9]{64}$/.test(PINNED_SCRIPT_SHA256)) {
    throw new Error("script_pin_missing_or_invalid");
  }

  const prepared = [];
  for (const item of SOURCE_FILES) {
    const bytes = await readFile(resolve(ROOT, item.path));
    if (!bytes.length || bytes.length > item.maxBytes || bytes.includes(0)) {
      throw new Error("invalid_source_file:" + item.path);
    }
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const entry = { key: item.key, bytes: bytes.length, sha256: sha256(bytes) };

    if (item.key === "runtime/Austerity.lua" && entry.sha256 !== PINNED_SCRIPT_SHA256) {
      throw new Error("script_pin_mismatch");
    }
    prepared.push({ item, bytes, entry });
  }
  return prepared;
}

async function uploadAndVerify(item) {
  const response = await apiRequest(objectUrl(item.item.key), {
    method: "PUT",
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(item.bytes.length),
    },
    body: item.bytes,
  });
  const metadata = await response.json();
  if (metadata?.success !== true || metadata.result?.key !== item.item.key ||
      Number(metadata.result?.size) !== item.bytes.length) {
    throw new Error("r2_upload_verification_failed:" + item.item.key);
  }

  const downloaded = await apiRequest(objectUrl(item.item.key), { method: "GET" });
  const stored = Buffer.from(await downloaded.arrayBuffer());
  if (stored.length !== item.entry.bytes || sha256(stored) !== item.entry.sha256) {
    throw new Error("r2_readback_digest_mismatch:" + item.item.key);
  }

  console.info(JSON.stringify({
    event: "r2_object_verified",
    key: item.item.key,
    bytes: item.entry.bytes,
    sha256: item.entry.sha256,
  }));
}

async function main() {
  await ensureBucket();
  const prepared = await loadSources();

  for (const item of prepared) {
    await uploadAndVerify(item);
  }

  const manifest = Buffer.from(JSON.stringify({
    version: 1,
    generatedAt: new Date().toISOString(),
    files: prepared.map((item) => item.entry),
  }, null, 2) + "\n", "utf8");

  const response = await apiRequest(objectUrl(MANIFEST_KEY), {
    method: "PUT",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": String(manifest.length),
    },
    body: manifest,
  });
  const metadata = await response.json();
  if (metadata?.success !== true || metadata.result?.key !== MANIFEST_KEY ||
      Number(metadata.result?.size) !== manifest.length) {
    throw new Error("r2_manifest_upload_failed");
  }

  const readbackResponse = await apiRequest(objectUrl(MANIFEST_KEY), { method: "GET" });
  const readback = Buffer.from(await readbackResponse.arrayBuffer());
  if (sha256(readback) !== sha256(manifest)) {
    throw new Error("r2_manifest_readback_failed");
  }

  console.info(JSON.stringify({
    event: "cloudflare_r2_migration_complete",
    bucket: BUCKET_NAME,
    objectCount: prepared.length + 1,
    totalBytes: prepared.reduce((sum, item) => sum + item.entry.bytes, 0) + manifest.length,
  }));
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "unknown_migration_error";
  console.error(JSON.stringify({
    event: "cloudflare_r2_migration_failed",
    reason: message.slice(0, 220),
  }));
  process.exitCode = 1;
});
