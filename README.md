# YS-Hub Protection Gateway

Cloud-delivered Luau source gateway with a separately hosted client integrity guard.

## Endpoints

- `/healthz`: service health.
- `/v1/guard?placeId=<runtime PlaceId>`: serves the guard from `anti_httpspy.lua`.
- `/v1/script?placeId=<runtime PlaceId>`: serves the protected script from `vault/Austerity.lua`.

Both protected endpoints require the exact PlaceId configured in Railway's `ALLOWED_PLACE_ID`, use the server-side GitHub token, apply per-IP rate limits, and disable browser/proxy caching. The client cannot supply a repository, branch, or file path.

## Client flow

1. The one-line loader performs a small local preflight check.
2. It requests and executes the cloud guard.
3. The guard performs layered checks and starts a periodic integrity check.
4. Only when the guard returns success does the loader request the main script.

The guard is cloud-hosted for centralized updates. It still executes on the client, and any code or response delivered to a client can be inspected or copied. Client-side checks are heuristic signals, not proof of a trustworthy runtime.

## Railway configuration

- `ALLOWED_PLACE_ID`: the allowed experience PlaceId.
- `GITHUB_TOKEN`: fine-grained token with Contents: Read-only permission.
- `GITHUB_OWNER`: `chinzhuoxuan3-byte` (default).
- `GITHUB_REPO`: `private-luau-vault` (default).
- `GITHUB_REF`: `main` (default).
- `SCRIPT_PATH`: `vault/Austerity.lua` (default).
- `GUARD_PATH`: `anti_httpspy.lua` (default).
- `SERVICE_ENABLED`: set to `false` to disable both delivery routes.

The service requires Node.js 20 or newer.

## Limits

A client-supplied PlaceId is only a filter; an external HTTP client can imitate it. Code delivered to a client can be captured. For stronger protection, keep sensitive logic and secrets on a trusted server and expose only the minimum required client interface.

## Loader

The current one-line loader is stored in `loader.lua`.
