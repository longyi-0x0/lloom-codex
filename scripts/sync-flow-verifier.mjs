import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const source = new URL("../../../tools/lloom-mcp/src/", import.meta.url);
const vendor = new URL("../vendor/", import.meta.url);

// Standalone plugin builds use the packaged copy of the workspace verifier.
if (existsSync(new URL("refactor.ts", source))) {
  const sourceDir = fileURLToPath(source);
  const { outputFiles } = await build({
    absWorkingDir: sourceDir,
    stdin: { contents: 'export { verifyFlows } from "./refactor.ts";', resolveDir: sourceDir },
    bundle: true,
    external: ["@lonyi/lloom-core"],
    format: "esm",
    platform: "node",
    target: "node22",
    write: false,
    banner: { js: "// Generated from tools/lloom-mcp/src/refactor.ts by scripts/sync-flow-verifier.mjs." },
  });
  await mkdir(vendor, { recursive: true });
  await writeFile(new URL("verify-flows.mjs", vendor), outputFiles[0].text);
}
