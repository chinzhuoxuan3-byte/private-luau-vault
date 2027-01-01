import { createHash } from "node:crypto";
import { createServer } from "node:http";
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

const MANIFEST_KEY = "runtime/manifest.json";
const SOURCE_FILES = [
  { path: "loader.lua", key: "runtime/loader.lua", maxBytes: 128 * 1024 },
  { path: "anti_httpspy.lua", key: "runtime/anti_httpspy.lua", maxBytes: 512 * 1024 },
  { path: "vault/Austerity.lua", key: "runtime/Austerity.lua", maxBytes: 4 * 1024 * 1024 },
];
const MAX_MANIFEST_BYTES = 64 * 1024;

const env = process.env;
const port = Number(env.PORT || 3000);
let ready = false;
let failureCode = null;

function required(name) {
  const value = String(env[name] || "").trim();
  if (!value) throw new Error("missing_" + name.toLowerCase());
  return value;
}

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function asUtf8(buffer, label, maxBytes) {
  if (!buffer.length || buffer.length > maxBytes) {
    throw new Error("invalid_size_" + label);
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  if (!text.trim() || text.includes("\0")) {
    throw new Error("invalid_content_" + label);
  }
  return text;
}

async function readObject(client, bucket, key, maxBytes) {
  const result = await client.send(new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  }));
  const bytes = Buffer.from(await result.Body.transformToByteArray());
  if (bytes.length > maxBytes) throw new Error("stored_object_too_large");
  return bytes;
}

async function fetchSource(owner, repo, ref, path) {
  const url = "https://raw.githubusercontent.com/" +
    encodeURIComponent(owner) + "/" +
    encodeURIComponent(repo) + "/" +
    encodeURIComponent(ref) + "/" +
    path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(url, {
    method: "GET",
    headers: { "User-Agent": "Private-Luau-Vault-Migration/1.0" },
    signal: AbortSignal.timeout(30_000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("github_source_http_" + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes;
}

async function verifyExisting(client, bucket, activePinnedScriptSha256) {
  try {
    const raw = await readObject(client, bucket, MANIFEST_KEY, MAX_MANIFEST_BYTES);
    const manifest = JSON.parse(raw.toString("utf8"));
    if (manifest?.version !== 1 || !Array.isArray(manifest.files)) return false;

    for (const item of SOURCE_FILES) {
      const entry = manifest.files.find(value => value.key === item.key);
      if (!entry || !Number.isSafeInteger(entry.bytes) ||
          !/^[a-f0-9]{64}$/.test(String(entry.sha256 || ""))) return false;
      if (item.key === "runtime/Austerity.lua" && activePinnedScriptSha256 &&
          entry.sha256 !== activePinnedScriptSha256) return false;

      const stored = await readObject(client, bucket, item.key, item.maxBytes);
      if (stored.length !== entry.bytes || sha256(stored) !== entry.sha256) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function migrate() {
  if (String(env.MIGRATION_AUTO_SYNC || "true").toLowerCase() !== "true") {
    console.info(JSON.stringify({ event: "storage_migration_skipped", reason: "disabled" }));
    return;
  }

  const endpoint = required("MIGRATION_S3_ENDPOINT");
  const bucket = required("MIGRATION_S3_BUCKET");
  const region = String(env.MIGRATION_S3_REGION || "auto").trim();
  const accessKeyId = required("MIGRATION_S3_ACCESS_KEY_ID");
  const secretAccessKey = required("MIGRATION_S3_SECRET_ACCESS_KEY");
  const owner = String(env.GITHUB_OWNER || "chinzhuoxuan3-byte");
  const repo = String(env.GITHUB_REPO || "private-luau-vault");
  const ref = String(env.GITHUB_REF || "main");
  const pinRequired = String(env.PINNED_SCRIPT_PIN_REQUIRED || "true").toLowerCase() !== "false";
  const pinnedScriptSha256 = String(env.PINNED_SCRIPT_SHA256 || "").trim().toLowerCase();
  if (pinRequired && !/^[a-f0-9]{64}$/.test(pinnedScriptSha256)) {
    throw new Error("script_pin_missing_or_invalid");
  }
  const activePinnedScriptSha256 = pinRequired ? pinnedScriptSha256 : "";
  const virtualHosted = String(env.MIGRATION_S3_VIRTUAL_HOSTED_STYLE || "true") === "true";

  const client = new S3Client({
    endpoint,
    region,
    forcePathStyle: !virtualHosted,
    credentials: { accessKeyId, secretAccessKey },
    maxAttempts: 3,
  });

  try {
    if (await verifyExisting(client, bucket, activePinnedScriptSha256)) {
      console.info(JSON.stringify({ event: "storage_migration_verified_existing", bucket }));
      return;
    }

    const preparedFiles = [];
    const manifestFiles = [];

    for (const item of SOURCE_FILES) {
      const raw = await fetchSource(owner, repo, ref, item.path);
      const text = asUtf8(raw, item.path.replace(/[^a-z0-9]+/gi, "_"), item.maxBytes);
      const body = Buffer.from(text, "utf8");
      const entry = {
        key: item.key,
        bytes: body.length,
        sha256: sha256(body),
      };

      if (item.key === "runtime/Austerity.lua" && activePinnedScriptSha256 && entry.sha256 !== activePinnedScriptSha256) {
        throw new Error("script_pin_mismatch");
      }

      preparedFiles.push({ item, body, entry });
    }

    for (const prepared of preparedFiles) {
      const { item, body, entry } = prepared;
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: item.key,
        Body: body,
        ContentLength: body.length,
        ContentType: "text/plain; charset=utf-8",
        CacheControl: "private, no-store",
      }));

      const head = await client.send(new HeadObjectCommand({
        Bucket: bucket,
        Key: item.key,
      }));
      if (Number(head.ContentLength) !== body.length) {
        throw new Error("upload_size_verification_failed_" + item.key);
      }

      const stored = await readObject(client, bucket, item.key, item.maxBytes);
      if (stored.length !== entry.bytes || sha256(stored) !== entry.sha256) {
        throw new Error("upload_digest_verification_failed_" + item.key);
      }

      manifestFiles.push(entry);
      console.info(JSON.stringify({
        event: "storage_object_verified",
        key: item.key,
        bytes: body.length,
        sha256: entry.sha256,
      }));
    }

    const manifest = Buffer.from(JSON.stringify({
      version: 1,
      generatedAt: new Date().toISOString(),
      files: manifestFiles,
    }, null, 2) + "\n", "utf8");

    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: MANIFEST_KEY,
      Body: manifest,
      ContentLength: manifest.length,
      ContentType: "application/json; charset=utf-8",
      CacheControl: "private, no-store",
    }));

    const storedManifest = await readObject(client, bucket, MANIFEST_KEY, MAX_MANIFEST_BYTES);
    if (sha256(storedManifest) !== sha256(manifest)) {
      throw new Error("manifest_verification_failed");
    }

    console.info(JSON.stringify({
      event: "storage_migration_complete",
      bucket,
      objectCount: manifestFiles.length + 1,
      totalBytes: manifestFiles.reduce((sum, item) => sum + item.bytes, 0),
    }));
  } finally {
    client.destroy();
  }
}

const server = createServer((request, response) => {
  if (request.method === "GET" && request.url === "/healthz") {
    const status = ready ? 200 : 503;
    response.writeHead(status, {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(ready ? "ok" : "starting");
    return;
  }
  response.writeHead(404, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end("Not Found");
});

server.listen(port, "0.0.0.0", () => {
  migrate().then(() => {
    ready = true;
  }).catch(error => {
    failureCode = error instanceof Error ? error.message : "migration_failed";
    console.error(JSON.stringify({
      event: "storage_migration_failed",
      code: failureCode.slice(0, 160),
    }));
    process.exitCode = 1;
    server.close(() => process.exit(1));
  });
});
