import { createHash } from "node:crypto";
import { cp, mkdir, open, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const hostRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = resolve(hostRoot, "..", "..");
const codexRoot = join(workspaceRoot, "host", "lloom-codex");
const vscodeRoot = join(workspaceRoot, "host", "lloom-vscode");
const args = process.argv.slice(2);
const force = args.includes("--force");
const reason = valueAfter("--reason") || "manual";

function valueAfter(option) {
  const index = args.indexOf(option);
  return index === -1 ? undefined : args[index + 1];
}

function executable(name) {
  if (process.platform !== "win32") return name;
  return `${name}.cmd`;
}

function run(label, command, commandArgs, cwd) {
  console.log(`[lloom-local] ${label}`);
  const options = { cwd, stdio: "inherit", env: process.env, windowsHide: true };
  const result = process.platform === "win32"
    ? spawnSync([command, ...commandArgs].map(shellQuote).join(" "), [], { ...options, shell: true })
    : spawnSync(command, commandArgs, options);
  if (result.error) throw new Error(`${label} failed: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} failed with exit code ${result.status}`);
}

function shellQuote(value) {
  const text = String(value);
  if (!/[\s"&|<>^]/.test(text)) return text;
  return `"${text.replaceAll("\"", "\\\"")}"`;
}

function capture(command, commandArgs, cwd) {
  const result = spawnSync(command, commandArgs, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.error || result.status !== 0) return "";
  return result.stdout.trim();
}

function git(repository, ...commandArgs) {
  return capture(process.platform === "win32" ? "git.exe" : "git", commandArgs, repository);
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function sha256(path) {
  const content = await readFile(path);
  return createHash("sha256").update(content).digest("hex");
}

async function ensureNpmDependencies(packageRoot) {
  const lockfile = join(packageRoot, "package-lock.json");
  const modules = join(packageRoot, "node_modules");
  const marker = join(modules, ".lloom-package-lock.sha256");
  const expected = await sha256(lockfile);
  let installed;
  try {
    installed = (await readFile(marker, "utf8")).trim();
  } catch {
    installed = "";
  }
  if (installed === expected && await exists(modules)) return;

  run(`installing dependencies in ${relative(workspaceRoot, packageRoot)}`, executable("npm"), [
    "ci", "--ignore-scripts", "--no-audit", "--no-fund",
  ], packageRoot);
  await writeFile(marker, `${expected}\n`);
}

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

async function findOnPath(name) {
  const command = process.platform === "win32" ? "where.exe" : "which";
  const result = capture(command, [name], workspaceRoot);
  return result.split(/\r?\n/).find(Boolean) || "";
}

async function findVscode() {
  const configured = process.env.LLOOM_VSCODE_BIN || process.env.VSCODE_BIN;
  if (configured) return configured;

  if (process.platform === "win32") {
    const candidates = [
      join(process.env.LOCALAPPDATA || "", "Programs", "Microsoft VS Code", "bin", "code.cmd"),
      join(process.env.ProgramFiles || "", "Microsoft VS Code", "bin", "code.cmd"),
      join(process.env["ProgramFiles(x86)"] || "", "Microsoft VS Code", "bin", "code.cmd"),
    ];
    for (const candidate of candidates) if (candidate && await exists(candidate)) return candidate;
  }
  return findOnPath("code");
}

async function installVscode() {
  const vscode = await findVscode();
  if (!vscode) throw new Error("找不到 VS Code 命令。可设置 LLOOM_VSCODE_BIN 指向 code 或 code.cmd。");

  const packageJson = await readJson(join(vscodeRoot, "package.json"));
  const vsix = join(vscodeRoot, `lloom-vscode-${packageJson.version}.vsix`);
  run("building VS Code extension", executable("npm"), ["run", "build"], vscodeRoot);
  run("packaging VS Code extension", executable("npx"), [
    "--yes", "@vscode/vsce@4.1.1", "package", "--no-dependencies", "--out", vsix,
  ], vscodeRoot);
  run("installing VS Code extension", vscode, ["--install-extension", vsix, "--force"], workspaceRoot);
}

async function listCodexCacheVersions(cacheRoot) {
  if (!await exists(cacheRoot)) return [];
  const entries = await readdir(cacheRoot, { withFileTypes: true });
  return entries.filter(entry => entry.isDirectory()).map(entry => join(cacheRoot, entry.name));
}

async function syncCodexCache(source, target) {
  await mkdir(target, { recursive: true });
  const sourceLock = join(source, "package-lock.json");
  const targetLock = join(target, "package-lock.json");
  let dependenciesChanged = true;
  if (await exists(targetLock)) {
    dependenciesChanged = (await sha256(sourceLock)) !== (await sha256(targetLock));
  }

  const sourceRoot = resolve(source);
  await cp(source, target, {
    recursive: true,
    force: true,
    filter: sourcePath => {
      const rel = relative(sourceRoot, resolve(sourcePath));
      if (!rel) return true;
      const parts = rel.split(sep);
      if (parts.includes(".git")) return false;
      if (!dependenciesChanged && parts[0] === "node_modules") return false;
      return true;
    },
  });
  console.log(`[lloom-local] synchronized Codex cache ${relative(workspaceRoot, target) || target}`);
}

async function installCodex() {
  const codex = process.env.LLOOM_CODEX_BIN || await findOnPath("codex") || executable("codex");
  const marketplace = join(codexRoot, ".agents", "plugins", "marketplace.json");
  if (!await exists(marketplace)) throw new Error(`缺少 Codex marketplace 文件 ${marketplace}`);

  run("registering local Codex marketplace", codex, ["plugin", "marketplace", "add", codexRoot], workspaceRoot);
  const manifest = await readJson(join(codexRoot, "plugin.json"));
  const codexHome = process.env.CODEX_HOME || join(homedir(), ".codex");
  const cacheRoot = join(codexHome, "plugins", "cache", "lloom", "lloom");
  const currentCache = join(cacheRoot, manifest.version);
  const existingCaches = await listCodexCacheVersions(cacheRoot);

  if (existingCaches.some(path => resolve(path) === resolve(currentCache))) {
    for (const cache of existingCaches) await syncCodexCache(codexRoot, cache);
    return;
  }

  try {
    run("installing Codex plugin", codex, ["plugin", "add", "lloom@lloom"], workspaceRoot);
  } catch (error) {
    const cachesAfterInstallAttempt = await listCodexCacheVersions(cacheRoot);
    const fallbackCaches = cachesAfterInstallAttempt.length ? cachesAfterInstallAttempt : existingCaches;
    if (!fallbackCaches.length) throw error;
    console.warn(`[lloom-local] Codex plugin refresh is busy. Updating the active local cache instead.`);
    for (const cache of fallbackCaches) await syncCodexCache(codexRoot, cache);
    return;
  }

  await syncCodexCache(codexRoot, currentCache);
}

async function install() {
  const branch = git(hostRoot, "symbolic-ref", "--quiet", "--short", "HEAD");
  if (!force && branch !== "main") {
    console.log(`[lloom-local] skip on branch ${branch || "detached HEAD"}`);
    return;
  }
  const head = git(hostRoot, "rev-parse", "HEAD");
  if (!head) throw new Error("无法读取当前 Git 提交。");

  const stamp = resolve(hostRoot, git(hostRoot, "rev-parse", "--git-path", "lloom-local-hosts-installed"));
  const lock = resolve(workspaceRoot, git(workspaceRoot, "rev-parse", "--git-path", "lloom-local-hosts.lock"));
  if (!force) {
    try {
      if ((await readFile(stamp, "utf8")).trim() === head) {
        console.log(`[lloom-local] ${head.slice(0, 12)} already installed`);
        return;
      }
    } catch {
      // The first update has no stamp yet.
    }
  }

  let lockHandle;
  try {
    lockHandle = await open(lock, "wx");
  } catch (error) {
    if (error.code === "EEXIST") {
      console.log("[lloom-local] another local host installation is already running");
      return;
    }
    throw error;
  }

  try {
    console.log(`[lloom-local] installing main ${head.slice(0, 12)} (${reason})`);
    run("building workspace packages", executable("pnpm"), ["run", "build"], workspaceRoot);
    await ensureNpmDependencies(codexRoot);
    await ensureNpmDependencies(vscodeRoot);
    run("building Codex plugin", executable("npm"), ["run", "build"], codexRoot);

    const failures = [];
    try { await installVscode(); } catch (error) { failures.push(`VS Code: ${error.message}`); }
    try { await installCodex(); } catch (error) { failures.push(`Codex: ${error.message}`); }
    if (failures.length) throw new Error(failures.join("\n"));

    await mkdir(dirname(stamp), { recursive: true });
    await writeFile(stamp, `${head}\n`);
    console.log("[lloom-local] VS Code and Codex are up to date");
  } finally {
    await lockHandle.close();
    await rm(lock, { force: true });
  }
}

install().catch(error => {
  console.error(`[lloom-local] ${error.stack || error.message}`);
  process.exitCode = 1;
});
