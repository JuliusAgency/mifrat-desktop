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
const os = require("node:os");
const { parseFlowRequest, flowRequestText, flowAsk } = require("./localFlowRequest");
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

function launchMac(folder, ask, stamp) {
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
      `claude ${sh(ask)}`,
      "exec $SHELL -l",
      "",
    ].join("\n"),
    { mode: 0o700 },
  );
  spawn("open", ["-a", "Terminal", script], { detached: true, stdio: "ignore" }).unref();
}

function launchWindows(folder, ask, stamp) {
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
      `  claude ${ps(ask)}`,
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

function launchLinux(folder, ask, stamp) {
  const script = path.join(dataDir(), `run-${stamp}.sh`);
  fs.writeFileSync(
    script,
    `#!/bin/sh\ncd -- ${sh(folder)} || exit 1\nclaude ${sh(ask)}\nexec "\${SHELL:-sh}"\n`,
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
  const folder = await confirmFolder(win, projectId, projectName, {
    message: "Run Claude Code on this computer?",
    detail: (where) =>
      `${title || "Mifrat task"}\n\nFolder: ${where}\n\nClaude Code opens in a terminal with this task. It uses your own Claude login and git access, and asks before it changes anything.`,
  });
  if (!folder) return { ok: false, reason: "cancelled" };
  return launch(folder, prompt, (file) => ASK + file);
}

/**
 * The remembered folder (picked now when there is none), confirmed by the
 * person in a system dialog that can also change it. "" when cancelled.
 * @param {import("electron").BrowserWindow} win
 * @param {string} projectId
 * @param {string} projectName
 * @param {{ message: string, detail: (folder: string) => string }} ask
 */
async function confirmFolder(win, projectId, projectName, ask) {
  let folder = folderFor(projectId);
  if (!folder) {
    folder = await pickFolder(win, projectName);
    if (!folder) return "";
    saveFolder(projectId, folder);
  }
  for (;;) {
    const { response } = await dialog.showMessageBox(win, {
      type: "question",
      buttons: ["Run", "Change folder…", "Cancel"],
      defaultId: 0,
      cancelId: 2,
      message: ask.message,
      detail: ask.detail(folder),
    });
    if (response === 2) return "";
    if (response === 0) return folder;
    const next = await pickFolder(win, projectName);
    if (next) {
      folder = next;
      saveFolder(projectId, folder);
    }
  }
}

/**
 * Writes `text` to a file of this app and opens Claude Code in a terminal in
 * `folder`, asked `askFor(file)`: only app-made paths reach the shell.
 * @param {string} folder @param {string} text
 * @param {(file: string) => string} askFor
 */
function launch(folder, text, askFor) {
  fs.mkdirSync(dataDir(), { recursive: true });
  prune();
  const stamp = `${Date.now()}`;
  const taskFile = path.join(dataDir(), `task-${stamp}.md`);
  fs.writeFileSync(taskFile, text);
  const ask = askFor(taskFile);
  try {
    if (process.platform === "darwin") launchMac(folder, ask, stamp);
    else if (process.platform === "win32") launchWindows(folder, ask, stamp);
    else launchLinux(folder, ask, stamp);
  } catch (error) {
    dialog.showErrorBox("Could not open a terminal", String(error?.message || error));
    return { ok: false, reason: "launch_failed" };
  }
  return { ok: true, folder };
}

/**
 * "Run the flow on this computer": Claude Code, in the project's folder,
 * runs the published flow the page names through the Julius plugin's julius-flow
 * skill, which walks it step by step through Mifrat (flow_local_run_start /
 * _next / _report). What the page may ask: localFlowRequest.js.
 *
 * It runs as a Claude Code chat inside Mifrat (localSessions.js), in Auto
 * mode: the page opens that chat, every step and question shows there, and
 * only risky actions stop for a card. `startChat` is localSessions' start.
 * @param {import("electron").BrowserWindow} win
 * @param {{ projectId: string, projectName?: string, flowId: string, flowName?: string, runType: string, taskId?: string, sprintName?: string, title?: string }} req
 * @param {(req: { agent: string, mode: string, projectId: string, projectName: string, prompt: string }) => { ok: boolean, id?: string, reason?: string }} startChat
 */
async function runFlowLocal(win, req, startChat) {
  const r = parseFlowRequest(req);
  if (!r) return { ok: false, reason: "invalid" };
  const folder = await confirmFolder(win, r.projectId, r.projectName, {
    message: "Run this flow on this computer?",
    detail: (where) =>
      `${r.isSprint ? `Sprint: ${r.sprintName}` : r.title}${r.flowName ? `\nFlow: ${r.flowName}` : ""}\n\nFolder: ${where}\n\nClaude Code runs the flow's published version step by step with the Julius plugin (julius-flow), in a Claude Code chat here in Mifrat, in Auto mode: safe steps run on their own and it asks before anything risky. Mifrat shows each step as it goes. It uses your own Claude login and git access.`,
  });
  if (!folder) return { ok: false, reason: "cancelled" };
  fs.mkdirSync(dataDir(), { recursive: true });
  prune();
  const requestFile = path.join(dataDir(), `task-${Date.now()}.md`);
  fs.writeFileSync(requestFile, flowRequestText(r, os.hostname()));
  const started = startChat({
    agent: "claude",
    mode: "auto",
    projectId: r.projectId,
    projectName: r.projectName,
    prompt: flowAsk(requestFile),
  });
  if (!started?.ok || !started.id) return { ok: false, reason: started?.reason || "start_failed" };
  return { ok: true, folder, localId: started.id };
}

module.exports = { runLocal, runFlowLocal, folderFor, pickFolder, saveFolder };
