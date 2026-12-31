# YS-Hub Protection Layer

A keyless delivery gateway for the public YS-Hub script.

## Rules

- Only `PlaceId = 7797557521` is accepted.
- All invalid routes, unsupported methods, disabled-service requests, wrong PlaceIds, rate-limited requests, and upstream failures return HTTP 404.
- The client cannot select a repository, branch, or file path.
- The server reads only `vault/Austerity.lua` from this repository.
- Source responses are not cached by browsers or proxies. The server keeps a short in-memory cache for 15 seconds.
- Per-client rate limit: 20 accepted-route requests per 60 seconds per observed client IP.
- No license keys, user accounts, or payment checks.

## Important limitation

A Roblox client-supplied PlaceId is a filter, not cryptographic proof of the running game. An external caller can imitate the query parameter. The local check in `loader.lua` is also bypassable. This design blocks accidental use in other games and raises the cost of bulk scraping; it cannot guarantee that a determined person cannot fetch or copy a script delivered to a client.

## Repository setup

1. Change this GitHub repository's visibility to **Private** before adding any protected Lua source.
2. Add the obfuscated script at exactly `vault/Austerity.lua`.
3. Do not commit GitHub tokens, Railway variables, or other secrets.

## Railway deployment

Create a Node.js service from this repository, branch `main`, using the repository root.

Set these Railway service variables:

| Variable | Value |
|---|---|
| `GITHUB_OWNER` | `chinzhuoxuan3-byte` |
| `GITHUB_REPO` | `private-luau-vault` |
| `GITHUB_REF` | `main` |
| `SCRIPT_PATH` | `vault/Austerity.lua` |
| `ALLOWED_PLACE_ID` | `7797557521` |
| `SERVICE_ENABLED` | `true` |
| `GITHUB_TOKEN` | Fine-grained GitHub token with **Contents: read-only** access to this repository |

Create the fine-grained token in GitHub and paste it directly into Railway's `GITHUB_TOKEN` variable. Do not send it in chat or place it in this repository. The token is only used by the server to read the private Lua file.

Railway should use the `npm start` start command. The app listens on Railway's `PORT` environment variable. Set the health check path to `/healthz`.

After the service is deployed, generate a Railway public domain and replace the placeholder domain in `loader.lua`.

## Emergency disable

Set `SERVICE_ENABLED=false` in Railway. Every script request will then receive HTTP 404. Set it back to `true` to resume delivery.

## Local run

Requires Node.js 20 or newer.

```bash
npm start
```

Without `GITHUB_TOKEN`, the script endpoint deliberately returns 404.
