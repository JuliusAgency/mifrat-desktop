// "Run on this computer": opens Claude Code in a terminal, in the folder the
// person picked for the project, working on a Mifrat task.
//
// It runs with the person's own git access, Claude login and tools; nothing
// leaves the computer through Mifrat. The web page only supplies the task text:
// it cannot pick the folder or the command, and the person confirms every run
// in a system dialog, so a page that misbehaves cannot start anything quietly.
const { app, dialog } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const MAX_PROMPT = 60_000;
const ID = /^[\w-]{1,128}$/;

const dataDir = () => path.join(app.getPath("userData"), "local-runs");
const foldersFile = () => path.join(app.getPath("userData"), "local-folders.json");

function readFolders() {
  try {
    const data = JSON.parse(fs.readFileSync(foldersFile(), "utf8"));
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

function saveFolder(projectId, folder) {
  const folders = readFolders();
  folders[projectId] = folder;
  fs.mkdirSync(path.dirname(foldersFile()), { recursive: true });
  fs.writeFileSync(foldersFile(), JSON.stringify(folders, null, 2));
}

/** The remembered folder, if it still exists. */
function folderFor(projectId) {
  const folder = ID.test(projectId) ? readFolders()[projectId] : "";
  return typeof folder === "string" && folder && fs.existsSync(folder) ? folder : "";
}

async function pickFolder(win, projectName) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: projectName
      ? `The code folder for ${projectName}`
      : "The project's code folder",
    buttonLabel: "Use this folder",
    properties: ["openDirectory", "createDirectory"],
  });
  return canceled || !filePaths[0] ? "" : filePaths[0];
}

// The command reads the task from a file, so no task text is ever parsed by a
// shell. Only the two paths are quoted, and both come from this app.
const sh = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;
const ps = (value) => `'${String(value).replace(/'/g, "''")}'`;

const ASK =
  "Work on the Mifrat task described in this file. Read it first, then follow it: ";

function launchMac(folder, taskFile, stamp) {
  const script = path.join(dataDir(), `run-${stamp}.command`);
  fs.writeFileSync(
    script,
    [
      "#!/bin/zsh -l",
      `cd -- ${sh(folder)} || exit 1`,
      "clear",
      'echo "Mifrat: running Claude Code in $PWD"',
      "if ! command -v claude >/dev/null 2>&1; then",
      '  echo "Claude Code is not installed. Install it: https://claude.com/claude-code"',
      "  exec $SHELL -l",
      "fi",
      `claude ${sh(ASK + taskFile)}`,
      "exec $SHELL -l",
      "",
    ].join("\n"),
    { mode: 0o700 },
  );
  spawn("open", ["-a", "Terminal", script], { detached: true, stdio: "ignore" }).unref();
}

function launchWindows(folder, taskFile, stamp) {
  const script = path.join(dataDir(), `run-${stamp}.ps1`);
  fs.writeFileSync(
    script,
    [
      `Set-Location -LiteralPath ${ps(folder)}`,
      "$Host.UI.RawUI.WindowTitle = 'Mifrat - Claude Code'",
      'Write-Host "Mifrat: running Claude Code in $PWD"',
      "if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {",
      "  Write-Host 'Claude Code is not installed. Install it: https://claude.com/claude-code'",
      "} else {",
      `  claude ${ps(ASK + taskFile)}`,
      "}",
      "",
    ].join("\r\n"),
  );
  // A detached console process gets its own window.
  spawn(
    "powershell.exe",
    ["-NoLogo", "-NoExit", "-ExecutionPolicy", "Bypass", "-File", script],
    { detached: true, stdio: "ignore", windowsHide: false },
  ).unref();
}

function launchLinux(folder, taskFile, stamp) {
  const script = path.join(dataDir(), `run-${stamp}.sh`);
  fs.writeFileSync(
    script,
    `#!/bin/sh\ncd -- ${sh(folder)} || exit 1\nclaude ${sh(ASK + taskFile)}\nexec "\${SHELL:-sh}"\n`,
    { mode: 0o700 },
  );
  spawn("x-terminal-emulator", ["-e", script], { detached: true, stdio: "ignore" }).unref();
}

/** Old task files and scripts: keep the newest 20. */
function prune() {
  try {
    const files = fs
      .readdirSync(dataDir())
      .map((name) => path.join(dataDir(), name))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    for (const file of files.slice(40)) fs.rmSync(file, { force: true });
  } catch {
    /* nothing to prune */
  }
}

/**
 * @param {import("electron").BrowserWindow} win
 * @param {{ projectId: string, projectName: string, title: string, prompt: string }} req
 */
async function runLocal(win, req) {
  const { projectId, projectName, title } = req;
  const prompt = String(req.prompt || "").slice(0, MAX_PROMPT);
  if (!ID.test(projectId) || !prompt.trim()) return { ok: false, reason: "invalid" };

  let folder = folderFor(projectId);
  if (!folder) {
    folder = await pickFolder(win, projectName);
    if (!folder) return { ok: false, reason: "cancelled" };
    saveFolder(projectId, folder);
  }

  for (;;) {
    const { response } = await dialog.showMessageBox(win, {
      type: "question",
      buttons: ["Run", "Change folder…", "Cancel"],
      defaultId: 0,
      cancelId: 2,
      message: `Run Claude Code on this computer?`,
      detail: `${title || "Mifrat task"}\n\nFolder: ${folder}\n\nClaude Code opens in a terminal with this task. It uses your own Claude login and git access, and asks before it changes anything.`,
    });
    if (response === 2) return { ok: false, reason: "cancelled" };
    if (response === 0) break;
    const next = await pickFolder(win, projectName);
    if (next) {
      folder = next;
      saveFolder(projectId, folder);
    }
  }

  fs.mkdirSync(dataDir(), { recursive: true });
  prune();
  const stamp = `${Date.now()}`;
  const taskFile = path.join(dataDir(), `task-${stamp}.md`);
  fs.writeFileSync(taskFile, prompt);

  try {
    if (process.platform === "darwin") launchMac(folder, taskFile, stamp);
    else if (process.platform === "win32") launchWindows(folder, taskFile, stamp);
    else launchLinux(folder, taskFile, stamp);
  } catch (error) {
    dialog.showErrorBox("Could not open a terminal", String(error?.message || error));
    return { ok: false, reason: "launch_failed" };
  }
  return { ok: true, folder };
}

module.exports = { runLocal, folderFor, pickFolder, saveFolder };
