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

const windowsConfirmation = `
$ErrorActionPreference = 'Stop'
if (-not [Environment]::UserInteractive) { exit 2 }
Add-Type -AssemblyName System.Windows.Forms
$owner = [Windows.Forms.Form]::new()
try {
  $owner.TopMost = $true
  $result = [Windows.Forms.MessageBox]::Show(
    $owner, $env:LLOOM_WORKSPACE_MESSAGE, 'lloom 工作区授权',
    [Windows.Forms.MessageBoxButtons]::OKCancel,
    [Windows.Forms.MessageBoxIcon]::Question,
    [Windows.Forms.MessageBoxDefaultButton]::Button2)
  if ($result -eq [Windows.Forms.DialogResult]::OK) { [Console]::Write('allow') }
} finally {
  $owner.Dispose()
}
`;
const macConfirmation = `
on run argv
  set reply to display dialog (item 1 of argv) with title "lloom 工作区授权" buttons {"取消", "允许"} default button "取消" cancel button "取消"
  if button returned of reply is "允许" then return "allow"
end run
`;

const powershell = () => resolve(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
const windowsArgs = script => ["-NoLogo", "-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")];
const cancelledOnMac = error => /\\(-128\\)\\s*$/.test(error.stderr ?? "");

export async function pickProjectFile(signal) {
  const windows = process.platform === "win32";
  if (!windows && process.platform !== "darwin") return { supported: false };

  const command = windows
    ? powershell()
    : "/usr/bin/osascript";
  const args = windows
    ? windowsArgs(windowsDialog)
    : ["-e", macDialog];
  try {
    const { stdout } = await run(command, args, { signal, windowsHide: true, timeout: 300_000 });
    return { supported: true, path: (windows ? stdout : stdout.replace(/\r?\n$/, "")) || null };
  } catch (error) {
    if (windows && error.code === 2) return { supported: false };
    if (!windows && cancelledOnMac(error)) return { supported: true, path: null };
    if (signal?.aborted) throw error;
    throw new Error("无法打开系统文件选择框。");
  }
}

export async function confirmProjectDirectory(message, signal) {
  const windows = process.platform === "win32";
  if (!windows && process.platform !== "darwin") return undefined;

  const command = windows ? powershell() : "/usr/bin/osascript";
  const args = windows ? windowsArgs(windowsConfirmation) : ["-e", macConfirmation, message];
  const env = windows ? { ...process.env, LLOOM_WORKSPACE_MESSAGE: message } : process.env;
  try {
    const { stdout } = await run(command, args, { env, signal, windowsHide: true, timeout: 45_000 });
    return stdout.trim() === "allow";
  } catch (error) {
    if (signal?.aborted) throw error;
    if (windows && error.code === 2) return undefined;
    if (!windows && cancelledOnMac(error)) return false;
    if (error.killed) throw new Error("项目目录授权等待超时。请重新打开工程并确认授权。");
    throw new Error("无法显示系统项目授权窗口。");
  }
}
