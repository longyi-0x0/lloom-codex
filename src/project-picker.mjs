import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { projectName } from "./design.mjs";

const run = promisify(execFile);
const windowsDialog = `
$ErrorActionPreference = 'Stop'
if (-not [Environment]::UserInteractive) { exit 2 }
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
$dialog = [Windows.Forms.OpenFileDialog]::new()
try {
  $dialog.Title = '打开 lloom 设计工程'
  $dialog.Filter = 'lloom 设计工程 (${projectName})|${projectName}'
  $dialog.RestoreDirectory = $true
  if ($dialog.ShowDialog() -eq [Windows.Forms.DialogResult]::OK) {
    [Console]::Write($dialog.FileName)
  }
} finally {
  $dialog.Dispose()
}
`;
const macDialog = 'POSIX path of (choose file with prompt "选择 lloom.design.json" of type {"json"})';

export async function pickProjectFile(signal) {
  const windows = process.platform === "win32";
  if (!windows && process.platform !== "darwin") return { supported: false };

  const command = windows
    ? resolve(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe")
    : "/usr/bin/osascript";
  const args = windows
    ? ["-NoLogo", "-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", Buffer.from(windowsDialog, "utf16le").toString("base64")]
    : ["-e", macDialog];
  try {
    const { stdout } = await run(command, args, { signal, windowsHide: true, timeout: 300_000 });
    return { supported: true, path: (windows ? stdout : stdout.replace(/\r?\n$/, "")) || null };
  } catch (error) {
    if (windows && error.code === 2) return { supported: false };
    if (!windows && /\(-128\)\s*$/.test(error.stderr ?? "")) return { supported: true, path: null };
    if (signal?.aborted) throw error;
    throw new Error("无法打开系统文件选择框。");
  }
}
