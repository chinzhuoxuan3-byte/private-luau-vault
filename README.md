# Private Luau Vault — License Authentication V5

Client-only delivery protection for Roblox executors. It does not require a Script, RemoteFunction, or installation inside another game's ServerScriptService.

## Bootstrap command

The existing bootstrap entrypoint remains compatible:

\`\`\`lua
loadstring(game:HttpGet("https://ys-hub-protection-gateway-production.up.railway.app/v1/loader?placeId="..game.PlaceId))()
\`\`\`

## Authentication flow

- \`GET /v1/loader?placeId=...\` remains the unauthenticated bootstrap route. It returns only \`loader.lua\`.
- \`GET /v1/guard\` and \`GET /v1/script\` require \`Authorization: Bearer <license-key>\`.
- The gateway stores SHA-256 hashes in \`VAULT_LICENSE_HASHES\`, never the raw license keys.
- The gateway requires \`GITHUB_TOKEN\` and always reads through the authenticated GitHub Contents API. It never falls back to GitHub Raw/public access.
- The loader reads \`getgenv().VAULT_LICENSE_KEY\` (or \`getgenv().PRIVATE_LUAU_VAULT_KEY\`) or \`PrivateLuauVault/license.key\`.
- The key is sent only in an Authorization header. It is never added to a URL.
- The guard must return \`true\` before the protected script is downloaded and executed.
- The existing 90-request per-minute route limit, response-size checks, no-store headers, decoy responses, and SHA-256 response metadata remain enabled.

## Important security limits

A client-only design cannot prove that a request came from an authentic Roblox game session. An executor can inspect its own memory and outgoing request headers. A license key prevents anonymous direct requests and simple PlaceId spoofing, but a license holder can still copy or share their key. Issue a separate key to each user and revoke a compromised key by removing its hash from \`VAULT_LICENSE_HASHES\`.

**The GitHub repository is currently Public.** That means its source files can be fetched directly from GitHub without going through this gateway. Change \`chinzhuoxuan3-byte/private-luau-vault\` to **Private** before treating the source as protected. Then set a GitHub fine-grained token on Railway with Contents: Read-only access to this repository. Do not put that token in the loader or in the repository.

Even after the repository is private, the gateway has to send the executable script to a client. A determined client can capture the code it receives. This is access control and delivery hardening, not impossible-to-reverse client-side encryption.

## 1. Create a license

Generate one unique key for each authorized user:

\`\`\`bash
KEY="$(openssl rand -hex 32)"
HASH="$(printf '%s' "$KEY" | openssl dgst -sha256 | awk '{print $2}')"
printf 'License key: %s\nSHA-256 hash: %s\n' "$KEY" "$HASH"
\`\`\`

Give the license key only to that user. Store only the hash in Railway. Multiple hashes can be comma-separated in \`VAULT_LICENSE_HASHES\`.

## 2. Railway variables

Configure these variables in the Railway service:

\`\`\`env
SERVICE_ENABLED=true
ALLOWED_PLACE_ID=138857780930989
GITHUB_OWNER=chinzhuoxuan3-byte
GITHUB_REPO=private-luau-vault
GITHUB_REF=main
GITHUB_TOKEN=<fine-grained token with Contents: Read-only>
VAULT_LICENSE_HASHES=<sha256-hash-1>,<sha256-hash-2>
\`\`\`

Remove the old \`VAULT_SERVER_TOKEN\` variable; this version does not use it.

Deploy \`railway/gateway.ts\` as the production Bun entrypoint. Both \`railway/gateway.ts\` and \`server.js\` use the same \`gateway-core.js\` authorization implementation, so their route and license behavior cannot drift.

## 3. Set the key in the executor

Before running the bootstrap command:

\`\`\`lua
getgenv().VAULT_LICENSE_KEY = "PASTE_THE_64_CHARACTER_LICENSE_KEY_HERE"
\`\`\`

Alternatively, save the key in \`PrivateLuauVault/license.key\` if the executor supports \`readfile\`.

The loader requires a header-capable executor HTTP API: \`request\`, \`http_request\`, \`syn.request\`, or \`http.request\`. It deliberately refuses to put the license in a URL when such an API is unavailable. It also requires \`crypt.hash\` (SHA-256 support) to verify the response body; it fails closed rather than silently skipping integrity verification.

## 4. Expected behavior

- Loader route with the allowed PlaceId: returns the bootstrap loader only.
- Direct GET to guard/script without a key: decoy response.
- A forged PlaceId without a valid key: decoy response.
- Wrong or revoked license: decoy response.
- Valid license on guard/script: returns the mapped protected resource.
- Guard failure: the main script is never requested or executed.

## 5. Local tests

\`\`\`bash
npm test
\`\`\`

The Node tests cover bootstrap delivery, valid and invalid licenses, PlaceId spoofing, decoy responses, rate limiting, hash metadata, disabled service handling, and protected route access.
