import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const EXPECTED_SHA256 = "1f6686a4f09ebc518c4c5120c668c6cd2782dec7af9a81c6c1f9c5aa830b3ca6";
const EXPECTED_SOURCE = `getgenv().SCRIPT_KEY = "3e889b82-68e5-41e3-9bd5-04a34b398112"

loadstring(game:HttpGet("https://api.jnkie.com/api/v1/luascripts/public/8e5a769c90ef11649e371600a3e003ae838255da16a49ba8a1adf35f21728d6c/download"))()
`;

test("final execution source is the approved Jnkie bootstrap", async () => {
  const source = await readFile(new URL("../vault/Austerity.lua", import.meta.url), "utf8");
  assert.equal(source, EXPECTED_SOURCE);
  const digest = createHash("sha256").update(source, "utf8").digest("hex");
  assert.equal(digest, EXPECTED_SHA256);
});
