# Private Luau Vault

Roblox Luau delivery through the Railway Gateway.

## Public entry

```lua
loadstring(game:HttpGet("https://ys-hub-protection-gateway-production.up.railway.app/v1/loader?placeId="..game.PlaceId))()
```

Do not use GitHub Raw as the public loader URL.

## Gateway routes

- `/healthz`: minimal health status.
- `/v1/loader?placeId=<runtime PlaceId>`: bootstrap loader.
- `/v1/guard?placeId=<runtime PlaceId>`: `anti_httpspy.lua`.
- `/v1/script?placeId=<runtime PlaceId>`: `vault/Austerity.lua`.
- `/v1/manifest?placeId=<runtime PlaceId>`: API version, resource SHA-256 digests and sizes.

## Current source mode

The current deployment supports two upstream modes:
- Private GitHub API mode when `GITHUB_TOKEN` is configured.
- Public Raw mode only when `ALLOW_PUBLIC_SOURCE_TEST=true`.

The repository is intentionally still public for the current testing phase. Before changing it to Private, configure a fine-grained GitHub token with Contents: Read-only and verify all routes in private mode. Then set `ALLOW_PUBLIC_SOURCE_TEST=false`.

## Railway variables

Required:
- `ALLOWED_PLACE_ID`: currently configured for the allowed experience.

Private mode:
- `GITHUB_TOKEN`: fine-grained token restricted to this repository with Contents: Read-only.

Optional:
- `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_REF`.
- `LOADER_PATH`, `GUARD_PATH`, `SCRIPT_PATH`.
- `ALLOW_PUBLIC_SOURCE_TEST`: testing fallback only; disable after private mode is verified.
- `SERVICE_ENABLED`: set to `false` for emergency shutdown.

## Reliability and observability

- Explicit route allowlist; no client-selected repository path.
- Exact single-parameter PlaceId validation.
- Per-route, per-observed-IP rate limits.
- Upstream fetch timeout and file-size limits.
- Short in-memory cache and in-flight request coalescing.
- Request IDs, structured server-side logs and stable error classes.
- SHA-256 and byte-size response headers.
- Manifest endpoint for comparing deployed resource revisions.
- No-store response headers.

## Client and security limitations

The client-delivered guard and script are visible to the client environment that executes them. Gateway hosting does not make client-side source impossible to inspect. PlaceId is a filter, not cryptographic proof of Roblox server identity. Keep credentials and sensitive game logic on trusted servers. The current client guard is a heuristic and may not identify every modified runtime or capture tool.
