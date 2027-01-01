# Private Luau Vault

Private-repository-backed Roblox Luau delivery through the Railway Gateway.

## Public entry

The supported public loader is:

```lua
loadstring(game:HttpGet("https://ys-hub-protection-gateway-production.up.railway.app/v1/loader?placeId="..game.PlaceId))()
```

Do not use a GitHub Raw URL for the loader. Once this repository is private, GitHub Raw links are not public entry points.

## Gateway routes

- `/v1/loader?placeId=<runtime PlaceId>` — returns the small bootstrap loader.
- `/v1/guard?placeId=<runtime PlaceId>` — returns `anti_httpspy.lua`.
- `/v1/script?placeId=<runtime PlaceId>` — returns `vault/Austerity.lua`.
- `/healthz` — service health.

The Gateway reads all three files from the private GitHub repository using a server-side fine-grained token. The token must never be placed in Luau code, a public repository, or chat.

## Railway environment variables

Required:
- `GITHUB_TOKEN`: fine-grained GitHub token with **Contents: Read-only** access to this repository.
- `ALLOWED_PLACE_ID`: the allowed Roblox PlaceId.

Optional:
- `GITHUB_OWNER`: defaults to `chinzhuoxuan3-byte`.
- `GITHUB_REPO`: defaults to `private-luau-vault`.
- `GITHUB_REF`: defaults to `main`.
- `LOADER_PATH`: defaults to `loader.lua`.
- `GUARD_PATH`: defaults to `anti_httpspy.lua`.
- `SCRIPT_PATH`: defaults to `vault/Austerity.lua`.
- `SERVICE_ENABLED`: set to `false` to disable delivery.

Service routes fail closed when `GITHUB_TOKEN` is missing or GitHub cannot provide the requested file. The Gateway applies a per-IP request limit, a 15-second in-memory source cache, strict path selection, PlaceId filtering, and no-store response headers.

## Client flow

1. Public entry fetches `/v1/loader` from Railway.
2. The bootstrap fetches and executes `/v1/guard`.
3. Only when the guard returns success does it fetch and execute `/v1/script`.

## Security limitations

PlaceId supplied by a client is a filter, not proof of Roblox server identity. Client-delivered Luau can be captured or inspected by the client executing it. Separating the guard from the loader keeps the guard source out of the loader response and keeps the repository private; it does not make the guard source impossible to retrieve. Sensitive logic and secrets should remain server-side.

## Repository privacy

After setting the Railway `GITHUB_TOKEN` variable and verifying the Gateway can read the private files, change this repository visibility to **Private**. The token must have access to the private repository.
