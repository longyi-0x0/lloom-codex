import { spawnSync } from "node:child_process";
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(import.meta.url);
const env = { ...process.env };
const previousHooks = ["post-merge", "post-rewrite", "post-checkout", "post-commit"];
const mainRef = "refs/heads/main";
const marker = "# Managed by lloom-codex/scripts/install-local-plugin.mjs";

function run(cwd, executable, args, capture = false) {
  const options = {
    cwd, env, encoding: "utf8", windowsHide: true,
    stdio: capture ? ["ignore", "pipe", "pipe"] : ["ignore", "inherit", "inherit"],
  };
  const result = process.platform === "win32" && /\.cmd$/i.test(executable)
    ? spawnSync([executable, ...args].map(arg => `"${arg}"`).join(" "), [], { ...options, shell: true })
    : spawnSync(executable, args, options);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(result.stderr?.trim() || `${executable} ${args.join(" ")} failed (${result.status ?? result.signal})`);
  }
  return result.stdout?.trim() ?? "";
}

function git(cwd, ...args) {
  return run(cwd, "git", args, true);
}

function gitPath(cwd, name) {
  return git(cwd, "rev-parse", "--path-format=absolute", "--git-path", name);
}

function shellPath(path) {
  const value = process.platform === "win32" ? path.replaceAll("\\", "/") : path;
  return "'" + value.replaceAll("'", "'\"'\"'") + "'";
}

function setup(repo) {
  const hookDir = gitPath(repo, "hooks");
  const hook = join(hookDir, "reference-transaction");
  const isManaged = file => existsSync(file) && readFileSync(file, "utf8").split("\n").includes(marker);
  if (existsSync(hook) && !isManaged(hook)) {
    throw new Error(`Existing Git hook at ${hook}`);
  }

  mkdirSync(hookDir, { recursive: true });
  const installedScript = join(hookDir, "lloom-install-local-plugin.mjs");
  writeFileSync(installedScript, readFileSync(script));
  const content = [
    "#!/bin/sh",
    marker,
    `exec ${shellPath(process.execPath)} ${shellPath(installedScript)} --hook ${shellPath(repo)} "$@"`,
    "",
  ].join("\n");
  writeFileSync(hook, content);
  chmodSync(hook, 0o755);
  for (const name of previousHooks) {
    const file = join(hookDir, name);
    if (isManaged(file)) rmSync(file);
  }
  console.log("[lloom-codex] Watching local main updates.");
}

function command(name) {
  return process.platform === "win32" ? `${name}.cmd` : name;
}

function codexCli() {
  if (env.LLOOM_CODEX_BIN) return env.LLOOM_CODEX_BIN;
  if (process.platform === "darwin") {
    for (const directory of ["/Applications", join(homedir(), "Applications")]) {
      for (const app of ["Codex.app", "ChatGPT.app"]) {
        const path = join(directory, app, "Contents/Resources/codex-cli/bin/codex");
        if (existsSync(path)) return path;
      }
    }
  }
  return command("codex");
}

function installPlugin(source, repo, gitDir) {
  run(source, command("npm"), ["run", "build"]);
  const localSettings = "workspace-roots.local.json";
  if (existsSync(join(repo, localSettings))) copyFileSync(join(repo, localSettings), join(source, localSettings));
  const codex = codexCli();
  const marketplace = join(gitDir, "lloom-local-marketplace");
  const previous = join(dirname(source), "previous");
  const { marketplaces } = JSON.parse(run(repo, codex, ["plugin", "marketplace", "list", "--json"], true));
  const configured = marketplaces.find(item => item.name === "lloom");
  const previousRoot = configured?.root;
  const canonical = path => existsSync(path) ? realpathSync(path) : resolve(path);
  const stableSource = previousRoot && canonical(previousRoot) === canonical(marketplace);
  if (configured && !stableSource && (!previousRoot || canonical(previousRoot) !== canonical(repo))) {
    throw new Error("The lloom marketplace is configured from a different checkout.");
  }

  if (existsSync(marketplace)) renameSync(marketplace, previous);
  let published = false;
  let removed = false;
  let registered = false;
  try {
    renameSync(source, marketplace);
    published = true;
    if (configured && !stableSource) {
      run(repo, codex, ["plugin", "marketplace", "remove", "lloom"]);
      removed = true;
    }
    run(repo, codex, ["plugin", "marketplace", "add", marketplace]);
    registered = true;
    run(repo, codex, ["plugin", "add", "lloom@lloom"]);
  } catch (error) {
    if (published) rmSync(marketplace, { recursive: true, force: true });
    if (existsSync(previous)) renameSync(previous, marketplace);
    try {
      if (registered && !stableSource) run(repo, codex, ["plugin", "marketplace", "remove", "lloom"]);
      if (removed) {
        run(repo, codex, ["plugin", "marketplace", "add", previousRoot]);
        run(repo, codex, ["plugin", "add", "lloom@lloom"]);
      }
    } catch (rollback) {
      throw new AggregateError([error, rollback], `${error.message}\nMarketplace restoration failed: ${rollback.message}`);
    }
    throw error;
  }
}

function workspaceFor(repo) {
  const parent = git(repo, "rev-parse", "--show-superproject-working-tree");
  const manifest = join(parent, "package.json");
  if (parent && existsSync(manifest) && JSON.parse(readFileSync(manifest, "utf8")).name === "lloom-workspace") {
    return parent;
  }
}

function exportCommit(repo, revision, destination) {
  mkdirSync(destination);
  const archive = join(dirname(destination), "snapshot.tar");
  git(repo, "archive", "--format=tar", `--output=${archive}`, revision);
  run(destination, "tar", ["-xf", archive]);
  rmSync(archive);
}

async function install(repo, fromHook) {
  const workspace = workspaceFor(repo);
  const gitDir = git(repo, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const lock = workspace ? gitPath(workspace, "lloom-plugin-install.lock") : join(gitDir, "lloom-plugin-install.lock");
  const deadline = Date.now() + 180_000;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${lock}`);
      await delay(500);
    }
  }

  let output;
  try {
    const head = git(repo, "rev-parse", fromHook ? mainRef : "HEAD");
    const stamp = join(gitDir, "lloom-codex-installed");
    if (fromHook && existsSync(stamp) && readFileSync(stamp, "utf8").trim() === head) return;

    console.log(`[lloom-codex] Building and installing ${head.slice(0, 12)}.`);
    if (workspace) {
      run(workspace, command("pnpm"), ["install", "--frozen-lockfile"]);
      run(workspace, command("pnpm"), ["run", "build"]);
    }
    output = mkdtempSync(join(gitDir, "lloom-plugin-build-"));
    const source = join(output, "source");
    exportCommit(repo, head, source);
    env.LLOOM_UI_ROOT ||= resolve(repo, "../../packages/lloom-ui");
    run(source, command("npm"), ["ci", "--ignore-scripts", "--no-audit", "--no-fund"]);
    installPlugin(source, repo, gitDir);
    writeFileSync(stamp, `${head}\n`);
  } finally {
    if (output) rmSync(output, { recursive: true, force: true });
    rmSync(lock, { recursive: true, force: true });
  }
}

async function main() {
  const [mode, hookRepo, phase] = process.argv.slice(2);
  const fromHook = mode === "--hook";
  if (fromHook) {
    const updates = readFileSync(0, "utf8").trim().split("\n");
    if (phase !== "committed") return;
    const changed = updates.some(line => {
      const [oldId, newId, ref] = line.split(" ");
      return ref === mainRef && oldId !== newId && /^[a-f0-9]{40,64}$/.test(newId) && !/^0+$/.test(newId);
    });
    if (!changed) return;
  }

  // A Git hook may inherit its repository and index paths from its caller.
  for (const key of git(process.cwd(), "rev-parse", "--local-env-vars").split("\n")) delete env[key];
  env.PATH = [dirname(process.execPath), env.PATH].filter(Boolean).join(delimiter);
  const repo = fromHook ? hookRepo : resolve(dirname(script), "..");
  if (mode === "--setup") return setup(repo);
  await install(repo, fromHook);
}

main().catch(error => {
  console.error(`[lloom-codex] Local installation failed: ${error.message}`);
  process.exitCode = 1;
});
