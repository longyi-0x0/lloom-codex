import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const mcp = JSON.parse(await readFile(resolve(root, "mcp.json"), "utf8"));
const server = mcp.mcpServers?.lloom;
if (server?.command !== "node" || server.args?.length !== 1 || server.args[0] !== "${PLUGIN_ROOT}/server.mjs") {
  throw new Error("Codex plugin MCP must start ${PLUGIN_ROOT}/server.mjs.");
}
if (Object.keys(mcp.mcpServers ?? {}).some(name => name !== "lloom")) {
  throw new Error("Codex plugin must expose only its own lloom MCP. Register the generic lloom MCP separately.");
}
