# Private Luau Vault

Roblox Luau delivery through the Railway Gateway. The gateway serves only an allowlisted set of files from the configured GitHub repository.

## Loader entry

Use the Railway URL, not GitHub Raw:

~~~lua
loadstring(game:HttpGet("https://ys-hub-protection-gateway-production.up.railway.app/v1/loader?placeId="..game.PlaceId))()
~~~

When SESSION_AUTH_REQUIRED is enabled (the secure default in server.js), this endpoint returns the session bootstrap. The bootstrap obtains a one-use ticket from the Roblox game server, redeems it, and then requests the guard and script with the short-lived session.

## Implemented routes

- GET /healthz: health and gateway version.
- POST /v1/session/issue: server-only ticket issuance; requires the X-YS-Vault-Server-Key header.
- GET /v1/session/redeem: one-use ticket redemption, bound to PlaceId, UserId and JobId.
- GET /v1/loader or /v2/loader: session bootstrap only.
- GET /v2/guard and /v2/script: require a valid session.

When SESSION_AUTH_REQUIRED=true, legacy /v1/guard and /v1/script are not exposed. Set SESSION_AUTH_REQUIRED=false only for temporary legacy compatibility; do not use that mode for production.

## Railway variables

Set these on the gateway service:

| Variable | Purpose |
| --- | --- |
| ALLOWED_PLACE_ID | Allowed Roblox PlaceId; currently 138857780930989. |
| GITHUB_OWNER | chinzhuoxuan3-byte |
| GITHUB_REPO | private-luau-vault |
| GITHUB_REF | main |
| GITHUB_TOKEN | Fine-grained token with Contents: Read-only access to this repository. Required for source retrieval. |
| ROBLOX_SERVER_SECRET | Random secret of at least 32 characters; shared only with the Roblox server Script attribute. |
| SESSION_AUTH_REQUIRED | true |
| SERVICE_ENABLED | true |
| SCRIPT_PATH | vault/Austerity.lua |
| SESSION_LOADER_PATH | loader.session.lua |
| GUARD_PATH | anti_httpspy.lua |

Do not enable a public-source fallback. The gateway intentionally fails closed when GITHUB_TOKEN is missing.

## Roblox server installation

1. Copy roblox/ServerScriptService/YSVaultSession.server.lua into ServerScriptService as a normal Script.
2. In Studio, add a Script Attribute named SERVER_SECRET and set its value to the same value as Railway's ROBLOX_SERVER_SECRET. Do not put the value into the source file or a LocalScript.
3. Enable HTTP Requests in the experience settings.
4. Publish the experience after the Script and attribute are configured.

The server Script creates ReplicatedStorage.YSVaultSession. Clients can request a ticket, but the server generates it only after checking the experience PlaceId and authenticating to the gateway with its server-only secret.

## Repository visibility warning

This repository is currently Public. The file vault/Austerity.lua is therefore directly readable from GitHub regardless of the Railway gateway. Gateway checks do not hide files in a public repository. Change the repository visibility to Private before treating the source as protected, then make sure GITHUB_TOKEN is configured with read-only Contents access.

Never commit a GitHub token, ROBLOX_SERVER_SECRET, or other credentials. If a credential is accidentally committed, revoke and replace it.

## Security limits

- Tickets are one-use and expire after 30 seconds.
- Sessions expire after 120 seconds and permit at most 8 protected resource requests.
- Ticket and session values are stored as SHA-256 hashes in gateway memory.
- In-memory state is lost on restart and is not shared between replicas. Keep the gateway at one replica until a shared atomic store is implemented.
- A session check controls delivery, not what happens after source reaches a client. Client-delivered Luau can still be inspected by the environment executing it. Keep valuable game logic and credentials on trusted Roblox servers.
- The anti-HTTP-spy guard is heuristic; it can have false positives and cannot guarantee detection of every capture or modified runtime.

## Local checks

Run:

~~~sh
npm test
~~~

The test suite uses Node's built-in test runner and does not need external dependencies.
