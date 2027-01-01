# Private Luau Vault

Roblox Luau delivery through the Railway Gateway.

## Existing loader (legacy compatibility)

~~~lua
loadstring(game:HttpGet("https://ys-hub-protection-gateway-production.up.railway.app/v1/loader?placeId="..game.PlaceId))()
~~~

This remains the current loader until the Roblox server-side ticket script is installed and SESSION_AUTH_REQUIRED=true is enabled.

## Session-authenticated flow (prepared)

- POST /v1/session/issue: accepts calls only from the Roblox game server using the secret header.
- GET or POST /v1/session/redeem: redeems a 30-second, one-use ticket bound to PlaceId, UserId and JobId.
- /v2/loader serves loader.session.lua.
- /v2/guard and /v2/script require a short-lived session token.
- Session tokens expire after 120 seconds and allow at most 8 resource requests.

### Roblox installation

Copy roblox/ServerScriptService/YSVaultSession.server.lua into ServerScriptService as a normal Script. Set SERVER_SECRET in that server-only script to the Railway ROBLOX_SERVER_SECRET value. Enable HTTP Requests in the Roblox experience settings.

Do not put the secret in a LocalScript, ReplicatedStorage, a ModuleScript replicated to clients, or a public repository.

After installing and publishing the server script, enable SESSION_AUTH_REQUIRED=true on Railway. The existing public entry URL then returns the session-based bootstrap automatically. Until that switch is enabled, legacy V1 delivery remains active for compatibility.

## Security and operational notes

- The server secret is stored only as a Railway variable and in the Roblox ServerScriptService script. Never commit it.
- Tickets are one-use and expire after 30 seconds; sessions expire after 120 seconds and are limited to 8 requests.
- Session state currently uses Gateway process memory. A restart invalidates outstanding tickets and sessions; use a shared atomic store before scaling horizontally.
- PlaceId remains a routing check, not server identity by itself. The authenticated issue endpoint depends on a secret held server-side.
- Client-delivered Luau is still visible to the client environment executing it. Session auth proves a current game-server-issued session; it does not prevent an authorized client from inspecting downloaded code.
- Keep sensitive game logic and credentials server-side.
