# YS-Hub Protection Gateway

Keyless delivery gateway for the public YS-Hub script.

## Runtime rules

- Only `PlaceId = 138857780930989` is accepted.
- Invalid paths, methods, parameters, disabled service, rate-limited requests, missing token, missing source, and GitHub failures return HTTP 404.
- The client cannot choose the repository, branch, or source path.
- The loader performs best-effort checks for known capture markers and Lua-closure hooks before requesting and compiling source; this is not a guarantee against HTTP Spy or executor-level interception.
- The server reads only `vault/Austerity.lua`.
- Browser/proxy caching is disabled; server-side cache is 15 seconds.
- Rate limit: 20 accepted-route requests per 60 seconds per observed IP.
- No license keys, accounts, or payment checks.

## Security limitation

A client-supplied PlaceId is only a filter, not cryptographic proof of the running Roblox experience. It can be imitated by an external HTTP client. Also, code delivered to a client can be copied. This gateway reduces casual access and bulk scraping; it cannot make client-delivered code impossible to extract.

## Final setup

1. Keep this repository public only while preparing the deployment. Before committing protected source, change it to **Private**.
2. Add your final obfuscated source at exactly `vault/Austerity.lua`.
3. Create a GitHub fine-grained token limited to this repository with **Contents: Read-only**.
4. Add that token to the Railway Function's `GITHUB_TOKEN` variable. Never paste it into chat or commit it.
5. Keep `SERVICE_ENABLED=true`. Use `false` for emergency shutdown.

Railway Function:
- Project: `Private Luau Vault`
- Service: `ys-hub-protection-gateway`
- Domain: `ys-hub-protection-gateway-production.up.railway.app`
- Health: `/healthz`
- Script: `/v1/script?placeId=138857780930989`

The source endpoint deliberately returns 404 until the private source and server-side token are both configured.

## Loader

The current ready-to-use loader is in `loader.lua`. It checks the PlaceId locally, performs best-effort capture/hook checks, fetches from the gateway, validates the response size, and compiles the returned source.

## Emergency disable

Set `SERVICE_ENABLED=false` in Railway. Requests to the script endpoint will return 404.

## Important

PlaceId filtering is not Roblox server attestation. Do not treat it as strong identity verification.
