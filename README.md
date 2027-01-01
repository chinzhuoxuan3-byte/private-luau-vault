# Private Luau Vault

A client-side Roblox loader backed by a Railway gateway. No Roblox game-server Script, RemoteFunction, or server-side installation is required.

## One-line loader

~~~lua
loadstring(game:HttpGet("https://ys-hub-protection-gateway-production.up.railway.app/v1/loader?placeId="..game.PlaceId))()
~~~

## Gateway routes

- GET /healthz — service health.
- GET /v1/loader?placeId=... — bootstrap loader.
- GET /v1/guard?placeId=... — environment guard.
- GET /v1/script?placeId=... — protected Luau payload.

The gateway only serves these three allowlisted files. It checks the exact PlaceId query, rejects additional parameters, rate-limits requests, enforces source size limits, and returns no-cache responses with SHA-256 headers.

## Railway deployment

The gateway reads files from its own deployed repository checkout. It does not need a GitHub API token and does not use a public Raw fallback.

Deploy this repository to the existing Railway gateway service with:

- Start command: npm start
- Healthcheck path: /healthz
- ALLOWED_PLACE_ID: 138857780930989
- SERVICE_ENABLED: true

The existing Railway public domain should remain attached to the gateway service.

## Important source-protection limitation

The repository is currently public. A public repository exposes its files independently of this gateway. Change the GitHub repository visibility to Private before treating the source as private.

Even with a private repository, the gateway must send the script to the client to execute it. The client can inspect or capture code it receives. This design adds a delivery gate and avoids exposing the GitHub source URL in the loader; it is not client-side source encryption and cannot make delivered code impossible to extract.

## Current guard

The loader runs anti_httpspy.lua first. If the guard does not return true, the payload is not requested or executed. Runtime-hook and capture-tool checks are heuristic and may produce false positives or miss modified environments.
