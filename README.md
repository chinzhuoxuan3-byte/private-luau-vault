# Private Luau Vault

A client-side Roblox loader backed by a Railway gateway. No Roblox game-server Script, RemoteFunction, or server-side installation is required.

## One-line loader

~~~lua
loadstring(game:HttpGet("https://ys-hub-protection-gateway-production.up.railway.app/v1/loader?placeId="..game.PlaceId))()
~~~

## Gateway routes

- GET /healthz — service health and gateway version.
- GET /v1/loader?placeId=... — bootstrap loader.
- GET /v1/guard?placeId=... — environment guard.
- GET /v1/script?placeId=... — protected Luau payload.

The gateway only serves these three allowlisted files. Valid resource routes have a per-caller limit of 90 requests per minute; excess requests receive the same ASCII decoy response. It validates the exact PlaceId query, applies per-client/per-route rate limits, enforces response-size limits, and returns no-store responses with SHA-256 metadata headers. Unknown GET paths, invalid PlaceId/query combinations, path segments ending in `.get`, oversized URLs, and requests exceeding per-route limits receive only the configured multiline Unicode ASCII art as `text/plain`. No image or remote asset is used. Suspicious requests are logged without recording the caller's raw IP, and decoy responses have a separate per-caller limit. The three valid loader routes remain unchanged.

The loader retries a failed HTTP request once, resolves loadstring from the executor environment with a standard fallback, compiles the guard before requesting the main payload, and only executes the payload after the guard returns true.

## Runtime deployment

The Railway gateway uses its Bun function runner. railway/gateway.ts is the production entrypoint. server.js is the equivalent Node.js implementation for a conventional Node deployment.

Gateway source defaults to GitHub Raw while the repository is public. When GITHUB_TOKEN is configured, it instead reads through GitHub's Contents API so the repository can be private. There is no fallback from a failed authenticated read to a public source.

Runtime variables:

- ALLOWED_PLACE_ID: 138857780930989
- GITHUB_OWNER: chinzhuoxuan3-byte
- GITHUB_REPO: private-luau-vault
- GITHUB_REF: main
- GITHUB_TOKEN: optional while the repo is public; fine-grained Contents: Read-only token when private
- SERVICE_ENABLED: true

## Source protection limitation

The repository is currently public. A public repository exposes its files independently of this gateway. Change the GitHub repository visibility to Private before treating the source as private, then set GITHUB_TOKEN on Railway.

Even with a private repository, the gateway must send the script to the client to execute it. The client can inspect or capture code it receives. PlaceId is a routing filter, not proof of a trusted client or game server. This design adds a delivery gate and avoids exposing the GitHub source URL in the loader; it is not client-side source encryption and cannot make delivered code impossible to extract.

## Guard limitation

The loader runs anti_httpspy.lua first. If the guard does not return true, the payload is not requested or executed. Runtime-hook and capture-tool checks are heuristic and can have false positives or miss modified environments.

## Local checks

Run:

~~~sh
npm test
bun test ./tests/bun-gateway.bun.ts
~~~
