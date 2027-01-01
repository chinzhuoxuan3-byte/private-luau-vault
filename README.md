# Private Luau Vault — Public Access V5.6

Client-only delivery gateway for a free/public Roblox script. End users do **not** need a license key, account, or per-user authorization.

## Bootstrap

\`\`\`lua
loadstring(game:HttpGet("https://ys-hub-protection-gateway-production.up.railway.app/v1/loader?placeId="..game.PlaceId))()
\`\`\`

## Public access model

- All users can use the script; there is no per-person key.
- \`/v1/loader\`, \`/v1/guard\`, and \`/v1/script\` all require the configured \`placeId\` query parameter.
- PlaceId is a compatibility gate, not authentication. A determined user can copy the ID and call the public endpoints directly.
- Requests are rate-limited per Railway `X-Real-IP` address. The default is 90 requests per minute for bootstrap/guard routes and 45 per minute for the final script route (`SCRIPT_RATE_LIMIT`); invalid/decoy requests use a separate limit. Caller-supplied `CF-Connecting-IP` and `X-Forwarded-For` are not used as limiter identities.
- Responses include SHA-256 and byte-length headers. The loader verifies both values through a header-capable request API, using the executor hash API when available and a built-in Luau SHA-256 implementation otherwise.
- The loader has a \`game:HttpGet\` fallback for executors without a request API. In that fallback, HTTP status and response headers are unavailable, so the gateway digest cannot be verified. Prefer an executor request API for integrity checking.
- The gateway caches each upstream resource briefly, bounds payload sizes, checks actual decoded byte length (without assuming transport Content-Length equals decompressed text length), rejects HTML/JSON error pages and NUL-containing bodies, uses timeouts, and returns no-store headers.
- No user credential or shared secret is embedded in the loader.

## Server-side GitHub access

The GitHub token is an **owner-controlled server credential**, not an end-user key. It belongs only in Railway variables and must never be committed or copied into the Lua loader.

While the GitHub repository is public, the gateway can read GitHub Raw without a token. Before switching the repository to Private:

1. Create a GitHub fine-grained token restricted to this repository with Contents: Read-only.
2. Add it to the Railway gateway service as \`GITHUB_TOKEN\`.
3. Set \`GITHUB_REQUIRE_TOKEN=true\` in Railway.
4. Then change the repository visibility to Private.

When \`GITHUB_REQUIRE_TOKEN=true\`, the gateway fails closed if no token is configured. It will not fall back to GitHub Raw. This prevents a missing token from silently changing the delivery path.

## Railway variables

\`\`\`env
SERVICE_ENABLED=true
ALLOWED_PLACE_ID=138857780930989
GITHUB_OWNER=chinzhuoxuan3-byte
GITHUB_REPO=private-luau-vault
GITHUB_REF=main
GITHUB_TOKEN=
GITHUB_REQUIRE_TOKEN=false
ROUTE_RATE_LIMIT=90
SCRIPT_RATE_LIMIT=45
PRIVATE_STORAGE_REQUIRED=true
S3_ENDPOINT=${{vault-files.ENDPOINT}}
S3_BUCKET=${{vault-files.BUCKET}}
S3_REGION=${{vault-files.REGION}}
S3_ACCESS_KEY_ID=${{vault-files.READ_ONLY_ACCESS_KEY_ID}}
S3_SECRET_ACCESS_KEY=${{vault-files.READ_ONLY_SECRET_ACCESS_KEY}}
PINNED_SCRIPT_PIN_REQUIRED=true
PINNED_SCRIPT_SHA256=0ff9c8783ca95287b0fbec04213c23a3405e322944d5eb6807509767a2512bd5
\`\`\`

For a private repository, set \`GITHUB_TOKEN\` and \`GITHUB_REQUIRE_TOKEN=true\`.

## Security limits

A public script cannot be made secret from its users. The client must receive code to execute, so a determined executor user can inspect or save the downloaded source. This gateway protects the origin from casual direct access only after the GitHub repository is private; it does not provide unextractable client-side encryption or prove a request came from a genuine Roblox session.

IP-based limits are best-effort. Shared networks can place many users behind one address, and proxy headers are not a cryptographic identity. The default limit is intentionally generous for public use and can be adjusted with \`ROUTE_RATE_LIMIT\`.

## Local tests

\`\`\`bash
npm test
bun test ./tests/bun-gateway.bun.ts
\`\`\`
The gateway pins `vault/Austerity.lua` by SHA-256. Keep `PINNED_SCRIPT_PIN_REQUIRED=true` and update `PINNED_SCRIPT_SHA256` whenever the final execution source changes. If the hash is absent or mismatched, the gateway fails closed with HTTP 502 instead of serving an unverified script.

