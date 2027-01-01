# Private Luau Vault — Cloudflare R2 + Workers

This repository contains a public-access delivery gateway for a free/public Roblox script. End users do **not** need a license key, account, or per-user authorization.

## Production cutover status

The Cloudflare implementation and release workflow are prepared in this repository. The existing Railway endpoint remains the active client endpoint until a Cloudflare account is connected and the first Worker deployment is verified. Do not change the loader URL or make this repository private before the cutover checklist below is complete.

## Current bootstrap

The existing bootstrap is retained temporarily:

\`\`\`lua
loadstring(game:HttpGet("https://ys-hub-protection-gateway-production.up.railway.app/v1/loader?placeId="..game.PlaceId))()
\`\`\`

After Cloudflare deploys, use the exact \`workers.dev\` URL printed by the release workflow to update the \`GATEWAY\` base URL in \`loader.lua\` and the guard URL in \`anti_httpspy.lua\`. The route suffixes remain \`/v1/loader\`, \`/v1/guard\`, and \`/v1/script\`.

## Architecture

- **Cloudflare Workers** serves the three existing routes.
- **Cloudflare R2** stores private runtime objects. The bucket has no public domain and is accessed only through a Worker R2 binding.
- The Worker verifies manifest entries, object byte lengths, SHA-256 digests, and the pinned final execution source before returning code.
- Rate limiting uses Cloudflare Rate Limiting bindings. Those limits are approximate and apply per Cloudflare location, not as one strict worldwide counter.
- The Worker does not fetch runtime source from GitHub. It fails closed if R2 is missing, invalid, or inconsistent.

## R2 object layout

| Object key | Source |
| --- | --- |
| \`runtime/loader.lua\` | \`loader.lua\` |
| \`runtime/anti_httpspy.lua\` | \`anti_httpspy.lua\` |
| \`runtime/Austerity.lua\` | \`vault/Austerity.lua\` |
| \`runtime/manifest.json\` | Generated after object upload and read-back verification |

The R2 bucket name is \`private-luau-vault-runtime\`. The migration job creates it in the APAC location hint if it does not already exist.

## One-time Cloudflare setup

### 1. Create a Cloudflare API token

First create the Worker once in the Cloudflare Dashboard:

1. Open **Workers & Pages → Create → Hello World** and deploy a placeholder Worker.
2. Name it exactly `private-luau-vault-gateway`.
3. Confirm its `workers.dev` address is enabled.

Then create an account API token with the narrowest available scope:

- **Workers → Editor**, scoped to the existing `private-luau-vault-gateway` Worker. This lets Wrangler update/deploy that Worker without granting permission to create or delete other Workers.
- **R2 → Workers R2 Storage Read** and **Workers R2 Storage Write**. The migration job needs to create/list the bucket, upload objects, and read them back for verification.

The R2 permissions are account-level for the Cloudflare REST API used by this migration workflow. Do not grant Zone DNS, Workers Routes, or unrelated permissions. Do not paste the token into chat, source files, or a client loader.

Cloudflare requires product-level Workers Admin to create a brand-new Worker with Wrangler. Creating the placeholder in the Dashboard first lets the CI token use the narrower per-Worker Editor role instead. See the official permission guidance linked below.

### 2. Add GitHub Actions secrets

In this repository, open **Settings → Secrets and variables → Actions → New repository secret** and add:

| Secret | Value |
| --- | --- |
| \`CLOUDFLARE_API_TOKEN\` | The Cloudflare account API token |
| \`CLOUDFLARE_ACCOUNT_ID\` | The Cloudflare account ID |

No R2 S3 access key or secret is needed by this workflow. The migration script uses the Cloudflare API directly.

### 3. Confirm a workers.dev subdomain

In Cloudflare Dashboard, open **Workers & Pages** and enable or confirm the account's \`workers.dev\` subdomain. The deployed Worker is named \`private-luau-vault-gateway\`.

## Deploy and migrate

1. Open the repository's **Actions** tab.
2. Choose **Cloudflare release**.
3. Select **Run workflow** and keep \`migrate-and-deploy\`.
4. The workflow runs the tests, creates the R2 bucket if needed, uploads the three source files, reads each object back and verifies the SHA-256 digest, writes the manifest last, then deploys the Worker.
5. Copy the exact \`workers.dev\` URL from the deployment output.

The workflow also supports \`migrate-only\` and \`deploy-only\`. Use \`migrate-and-deploy\` for the first release so the Worker is not deployed before its R2 objects exist.

## Verification and cutover

Before changing any client URL:

1. Confirm the R2 bucket contains all four keys listed above.
2. Request \`/healthz\` and expect HTTP 200 with body \`ok\`.
3. Request each of \`/v1/loader\`, \`/v1/guard\`, and \`/v1/script\` with the configured \`placeId\`.
4. Confirm HTTP 200, the expected source body, and the \`X-Resource-SHA256\` and \`X-Resource-Bytes\` headers.
5. Confirm an incorrect \`placeId\` is rejected and that a modified R2 object returns HTTP 502.
6. Only then update the URLs in \`loader.lua\` and \`anti_httpspy.lua\`, update the public bootstrap URL, and run the checks again.
7. After the Worker is serving all resources from R2 and the migration workflow is no longer needed, you may change this GitHub repository to Private. Keep GitHub Actions enabled for future controlled releases.

Do not treat a successful GitHub workflow start as a successful deployment. Confirm the workflow job completes successfully and test the live Worker endpoints.

## Public access model and limitations

- All users can use the script; there is no per-person key.
- \`placeId\` is a compatibility gate, not authentication. A determined user can copy the ID and call the public endpoints directly.
- Cloudflare Rate Limiting bindings are approximate per location. Mobile carriers and shared networks can place many users behind one IP address; a strict global quota would require a Durable Object or another shared counter.
- A public script cannot be made secret from its users. The client must receive code to execute, so a determined user can inspect or save the downloaded source.
- The shared Jnkie \`SCRIPT_KEY\` in the final execution wrapper is client-visible and extractable by every user. Treat it as public and rotate it through Jnkie if it is revoked or abused.
- The gateway's SHA-256 pin covers the wrapper in \`vault/Austerity.lua\` only. The Jnkie payload is fetched directly by each client and is not mirrored or integrity-pinned by this gateway.

## Pinned execution source

The current final execution wrapper is pinned with SHA-256:

\`\`\`text
1f6686a4f09ebc518c4c5120c668c6cd2782dec7af9a81c6c1f9c5aa830b3ca6
\`\`\`

Keep \`PINNED_SCRIPT_PIN_REQUIRED=true\` and update the hash in \`wrangler.toml\` and the release workflow only when the approved final execution source changes.

## Tests

\`\`\`bash
npm test
node --check cloudflare/worker.js
node --check scripts/migrate-cloudflare-r2.js
\`\`\`
