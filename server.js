import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { createGateway } from "./gateway-core.js";

export function createVaultServer(options = {}) {
  const handler = createGateway(options);
  return createServer(async (req, res) => {
    try {
      const request = new Request(new URL(req.url || "/", "http://localhost"), {
        method: req.method,
        headers: req.headers,
      });
      const result = await handler(request);
      res.writeHead(result.status, Object.fromEntries(result.headers.entries()));
      res.end(Buffer.from(await result.arrayBuffer()));
    } catch {
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
        res.end("Internal Server Error");
      } else res.destroy();
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = createVaultServer();
  server.listen(Number(process.env.PORT || 3000), "0.0.0.0", () => {
    console.log("Private Luau Vault Gateway v5.2.0 ready");
  });
}
