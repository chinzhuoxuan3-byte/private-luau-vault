# Private Luau Vault — Public Access V5.6

Client-only delivery gateway for a free/public Roblox script. End users do **not** need a license key, account, or per-user authorization.

## Bootstrap

```lua
loadstring(game:HttpGet("https://ys-hub-protection-gateway-production.up.railway.app/v1/loader?placeId="..game.PlaceId))()
```

## Public access model

- All users can use the script; there is no per-person key.
- `/v1/loader`, `/v1/guard`, and `/v1/script` require the configured `placeId` query parameter.
- PlaceId is a compatibility gate, not authentication. A determined user can copy the ID and call the public endpoints directly.
- Requests are rate-limited by Railway's `X-Real-IP`. Defaults are 90 requests/minute for loader/guard and 45 requests/minute for the final script route. Invalid requests use a separate limit. Caller-provided forwarding headers are not trusted as limiter identities.
- Responses include SHA-256 and byte-length headers. The loader verifies them through a header-capable request API, using an executor hash API when available and a built-in Luau SHA-256 implementation otherwise.
- The `game:HttpGet` fallback cannot inspect HTTP status or response headers, so it cannot verify the gateway digest. Prefer an executor request API when available.
- The gateway bounds payload sizes, validates content, applies timeouts, uses short caching, and returns no-store headers.
- No per-user credential is embedded in the loader. The shared Jnkie `SCRIPT_KEY` in the final execution wrapper is client-visible and extractable by every user; treat it as public and rotate it through Jnkie if it is revoked or abused.

## Private runtime storage

The canonical production bucket is `vault-files`. The gateway reads these private object keys:

| Object key | Source file |
| --- | --- |
| `runtime/loader.lua` | `loader.lua` |
| `runtime/anti_httpspy.lua` | `anti_httpspy.lua` |
| `runtime/Austerity.lua` | `vault/Austerity.lua` |
| `runtime/manifest.json` | Generated migration manifest |

The manifest records each object's UTF-8 byte length and SHA-256 digest. The gateway checks the manifest and re-hashes each downloaded object before serving it. Keep `PRIVATE_STORAGE_REQUIRED=true`; when private storage is unavailable or inconsistent, the gateway must fail closed rather than fall back to public GitHub.

### Migration service

Run the separate Railway service with start command:

```bash
node scripts/migrate-storage.js
```

The worker fetches the three source files while this GitHub repository is still public. It verifies the pinned `vault/Austerity.lua` digest before writing, uploads all three files to `vault-files`, reads each one back and verifies its byte length and digest, then writes `runtime/manifest.json` last. Its `/healthz` endpoint returns 200 only after migration and verification complete; failures return a non-200 status.

The migration worker needs the `MIGRATION_S3_*` variables with **write** credentials. Keep those credentials on the migration service only. Once migration is verified, disable migration auto-sync and remove the worker's write credentials unless another controlled migration is planned.

### Gateway service

The public gateway must have **read-only** bucket credentials only:

```env
PRIVATE_STORAGE_REQUIRED=true
S3_ENDPOINT=${{vault-files.ENDPOINT}}
S3_BUCKET=${{vault-files.BUCKET}}
S3_REGION=${{vault-files.REGION}}
S3_ACCESS_KEY_ID=${{vault-files.READ_ONLY_ACCESS_KEY_ID}}
S3_SECRET_ACCESS_KEY=${{vault-files.READ_ONLY_SECRET_ACCESS_KEY}}
S3_VIRTUAL_HOSTED_STYLE=true
```

Do not put bucket write credentials, GitHub personal tokens, or migration secrets in the loader. Do not configure `MIGRATION_S3_*` on the public gateway.

## Safe cutover order

1. Keep the GitHub repository public while the migration worker reads the source files.
2. Configure `vault-files` and the separate migration service. The worker's write credentials must be restricted to the server-side migration service.
3. Run migration and confirm all four objects exist in the bucket. Read back the objects and verify the manifest and hashes.
4. Configure the gateway with read-only credentials and `PRIVATE_STORAGE_REQUIRED=true`.
5. Verify `/v1/loader`, `/v1/guard`, and `/v1/script` through the public domain. Confirm normal public access and digest headers.
6. Only after all checks pass, change the GitHub repository visibility to Private. Then configure a server-side fine-grained GitHub token only if a later maintenance workflow genuinely needs GitHub API access; it is not an end-user key.

**Do not make the repository Private before the bucket is populated and the live gateway has passed the endpoint checks.** A successful Railway configuration update alone does not prove that the migration or cutover has completed.

## Pinned execution source

The final execution source now sets the shared Jnkie `SCRIPT_KEY` and downloads the configured public Jnkie script. The gateway's SHA-256 pin covers this wrapper only; the Jnkie payload is fetched directly by each client and is not mirrored or integrity-pinned by this gateway. The Jnkie key and URL are client-visible. The wrapper is pinned with SHA-256:

```text
1f6686a4f09ebc518c4c5120c668c6cd2782dec7af9a81c6c1f9c5aa830b3ca6
```

Keep `PINNED_SCRIPT_PIN_REQUIRED=true` and set `PINNED_SCRIPT_SHA256` to the digest above. Update the pin only when the approved final execution source changes. A missing or mismatched required pin must fail closed.

## Security limits

A public script cannot be made secret from its users. The client must receive code to execute, so a determined executor user can inspect or save the downloaded source. Private storage protects the origin and avoids exposing the source through the public GitHub repository after cutover; it does not provide unextractable client-side encryption or prove a request came from a genuine Roblox session.

IP-based rate limits are best-effort. Shared networks can place many users behind one address, and proxy headers are not a cryptographic identity. The defaults are intentionally generous for a public script.

## Local tests

```bash
npm test
bun test ./tests/bun-gateway.bun.ts
```
