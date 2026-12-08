// Updates that need nothing from the person but a restart (owner, 2026-12-08:
// "Make the version self updating, not causing user action apart of
// restart").
//
//   - Checks at start, every 2 hours and when the computer wakes up.
//   - Downloads in the background. Windows and a Developer ID signed Mac use
//     electron-updater. The ad-hoc signed Mac build cannot install through it
//     (Squirrel.Mac needs a Developer ID), so it downloads the release's zip,
//     checks it against latest-mac.yml's sha512, unpacks it with ditto and,
//     once Mifrat has quit, a small detached script swaps the app bundle.
//   - Installs whenever Mifrat quits (the menu, the tray, a restart of the
//     computer), and restarts by itself when nobody is using it: no meeting
//     is being recorded, no call is on, no local Claude Code / Codex session
//     runs, and the computer has been idle for 10 minutes (or Mifrat is
//     hidden by the clock and the computer idle for a minute). It comes back
//     hidden when it was hidden. A page with unsaved changes stops that
//     restart; it is tried again later.
//   - The tray and the app menu show "Restart to update" once it is ready.
// Electron is passed in (deps), so this file runs in tests without it.

const CHECK_EVERY_MS = 2 * 60 * 60 * 1000;
const IDLE_CHECK_MS = 60 * 1000;
const IDLE_SECONDS = 10 * 60;
const HIDDEN_IDLE_SECONDS = 60;
/** A restart started by an update brings Mifrat back the way it was. */
const RESTART_FILE = "update-restart.json";
const RESTART_FRESH_MS = 5 * 60 * 1000;

/**
 * Where the ad-hoc signed Mac app lives: the bundle that holds this binary.
 * @param {string} execPath e.g. /Applications/Mifrat.app/Contents/MacOS/Mifrat
 */
function macBundleOf(execPath) {
  const parts = String(execPath).split("/");
  const at = parts.findIndex((p) => p.endsWith(".app"));
  return at < 0 ? "" : parts.slice(0, at + 1).join("/");
}

/**
 * The zip of this Mac's architecture in a latest-mac.yml update info.
 * @param {{ files?: Array<{ url: string, sha512: string, size?: number }> }} info
 * @param {string} arch "arm64" | "x64"
 */
function macZipOf(info, arch) {
  const files = Array.isArray(info?.files) ? info.files : [];
  return (
    files.find((f) => /\.zip$/i.test(f.url) && f.url.includes(`-${arch}.`)) ||
    // x64 builds may carry no architecture in the name.
    (arch === "x64"
      ? files.find((f) => /\.zip$/i.test(f.url) && !/arm64/i.test(f.url))
      : null) ||
    null
  );
}

/** The shell script that swaps the bundle once Mifrat's process has ended. */
function macSwapScript() {
  return [
    "#!/bin/sh",
    '# $1 pid, $2 new Mifrat.app, $3 installed Mifrat.app, $4 relaunch (1/0)',
    'while kill -0 "$1" 2>/dev/null; do sleep 0.5; done',
    'backup="$3.previous"',
    'rm -rf "$backup"',
    'if mv "$3" "$backup" && ditto "$2" "$3"; then',
    '  xattr -dr com.apple.quarantine "$3" 2>/dev/null',
    '  rm -rf "$backup" "$2"',
    "else",
    '  rm -rf "$3"; mv "$backup" "$3"',
    "fi",
    '[ "$4" = "1" ] && open "$3"',
    "exit 0",
    "",
  ].join("\n");
}

/**
 * Whether now is a good moment to restart by itself.
 * @param {{ busy: boolean, idleSeconds: number, windowVisible: boolean }} now
 */
function quietNow({ busy, idleSeconds, windowVisible }) {
  if (busy) return false;
  if (idleSeconds >= IDLE_SECONDS) return true;
  return !windowVisible && idleSeconds >= HIDDEN_IDLE_SECONDS;
}

/**
 * @param {{
 *   app: any, path: any, fs: any, os: any,
 *   autoUpdater: () => any,
 *   powerMonitor: any,
 *   macSigned: boolean,
 *   platform?: string, arch?: string, execPath?: string,
 *   releases: string,
 *   download: (url: string, file: string) => Promise<void>,
 *   sha512: (file: string) => Promise<string>,
 *   run: (cmd: string, args: string[]) => Promise<void>,
 *   spawnDetached: (cmd: string, args: string[]) => void,
 *   busy: () => boolean,
 *   windowVisible: () => boolean,
 *   onReady: (version: string) => void,
 *   onFallback?: (info: { version: string }) => void,
 *   beforeRestart: () => void,
 *   log?: (...args: any[]) => void,
 * }} deps
 */
function createUpdates(deps) {
  const platform = deps.platform || process.platform;
  const arch = deps.arch || process.arch;
  const log = deps.log || (() => {});
  const macZip = platform === "darwin" && !deps.macSigned;
  /** @type {null | { version: string, macApp?: string }} */
  let ready = null;
  let checking = false;
  let restarting = false;
  let swapLaunched = false;
  /** The quit in progress is an update restart: start the new version after. */
  let relaunchWanted = false;
  let updater = null;
  const timers = [];

  function markReady(version, extra = {}) {
    if (ready?.version === version) return;
    ready = { version, ...extra };
    log("update ready", version);
    deps.onReady(version);
  }

  async function prepareMacZip(info) {
    const file = macZipOf(info, arch);
    const bundle = macBundleOf(deps.execPath || process.execPath);
    if (!file || !bundle) return deps.onFallback?.(info);
    // The person must be able to replace the app where it is.
    try {
      deps.fs.accessSync(deps.path.dirname(bundle), deps.fs.constants.W_OK);
      deps.fs.accessSync(bundle, deps.fs.constants.W_OK);
    } catch {
      return deps.onFallback?.(info);
    }
    const dir = deps.path.join(deps.os.tmpdir(), `mifrat-update-${info.version}`);
    const zip = deps.path.join(dir, "Mifrat.zip");
    const unpacked = deps.path.join(dir, "app");
    deps.fs.rmSync(dir, { recursive: true, force: true });
    deps.fs.mkdirSync(unpacked, { recursive: true });
    const url = /^https?:/.test(file.url)
      ? file.url
      : `${deps.releases}/download/v${info.version}/${file.url}`;
    await deps.download(url, zip);
    const got = await deps.sha512(zip);
    if (file.sha512 && got !== file.sha512)
      throw new Error(`sha512 mismatch for ${file.url}`);
    await deps.run("/usr/bin/ditto", ["-x", "-k", zip, unpacked]);
    const app = deps.fs
      .readdirSync(unpacked)
      .find((name) => name.endsWith(".app"));
    if (!app) throw new Error("no app in the update zip");
    deps.fs.rmSync(zip, { force: true });
    markReady(info.version, {
      macApp: deps.path.join(unpacked, app),
      bundle,
    });
  }

  function setup() {
    updater = deps.autoUpdater();
    updater.autoDownload = !macZip;
    updater.autoInstallOnAppQuit = !macZip;
    updater.on("error", (error) => log("update error", error?.message || error));
    updater.on("update-downloaded", (info) => markReady(info.version));
    if (macZip)
      updater.on("update-available", (info) => {
        if (ready?.version === info.version) return;
        prepareMacZip(info).catch((error) => {
          log("mac update failed", error?.message || error);
          deps.onFallback?.(info);
        });
      });
  }

  async function check() {
    if (checking || restarting) return;
    checking = true;
    try {
      await updater.checkForUpdates();
    } catch (error) {
      log("update check failed", error?.message || error);
    } finally {
      checking = false;
    }
  }

  /** The Mac swap runs after Mifrat's process ends. */
  function launchMacSwap(relaunch) {
    if (!ready?.macApp || swapLaunched) return;
    swapLaunched = true;
    const script = deps.path.join(deps.os.tmpdir(), "mifrat-update-swap.sh");
    deps.fs.writeFileSync(script, macSwapScript(), { mode: 0o755 });
    deps.spawnDetached("/bin/sh", [
      script,
      String(process.pid),
      ready.macApp,
      ready.bundle,
      relaunch ? "1" : "0",
    ]);
  }

  function rememberRestart(hidden) {
    try {
      deps.fs.writeFileSync(
        deps.path.join(deps.app.getPath("userData"), RESTART_FILE),
        JSON.stringify({ hidden: !!hidden, at: Date.now() }),
      );
    } catch {
      /* the window just shows */
    }
  }

  /**
   * Restart into the new version now.
   * @param {{ hidden?: boolean }} [options]
   */
  function restart({ hidden = false } = {}) {
    if (!ready || restarting) return false;
    restarting = true;
    rememberRestart(hidden);
    deps.beforeRestart();
    if (macZip) {
      // The swap starts at "will-quit" (onQuit), once nothing can cancel it.
      relaunchWanted = true;
      deps.app.quit();
    } else {
      // Silent install, then Mifrat starts again.
      updater.quitAndInstall(true, true);
    }
    return true;
  }

  /**
   * Mifrat is really quitting ("will-quit": windows closed, nothing can stop
   * it now): the ready Mac update goes in on the way out, and Mifrat starts
   * again when this was an update restart.
   */
  function onQuit() {
    if (macZip && ready) launchMacSwap(relaunchWanted);
  }

  /** A quit that did not happen (unsaved changes): try again later. */
  function restartCancelled() {
    restarting = false;
    relaunchWanted = false;
  }

  function idleTick() {
    if (!ready || restarting) return;
    const visible = deps.windowVisible();
    const now = {
      busy: deps.busy(),
      idleSeconds: deps.powerMonitor.getSystemIdleTime(),
      windowVisible: visible,
    };
    if (quietNow(now)) restart({ hidden: !visible });
  }

  return {
    start() {
      setup();
      check();
      timers.push(setInterval(check, CHECK_EVERY_MS));
      timers.push(setInterval(idleTick, IDLE_CHECK_MS));
      deps.powerMonitor.on("resume", () => setTimeout(check, 30_000));
      for (const t of timers) t.unref?.();
    },
    check,
    ready: () => ready,
    restart,
    onQuit,
    restartCancelled,
    idleTick,
  };
}

/**
 * Read once at start: was this launch an update restart, and should the
 * window stay hidden? The note is removed either way.
 * @param {{ fs: any, path: any, userData: string, now?: number }} deps
 */
function takeRestartNote({ fs, path, userData, now = Date.now() }) {
  const file = path.join(userData, RESTART_FILE);
  try {
    const note = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.rmSync(file, { force: true });
    return now - Number(note.at || 0) <= RESTART_FRESH_MS
      ? { updated: true, hidden: !!note.hidden }
      : { updated: false, hidden: false };
  } catch {
    return { updated: false, hidden: false };
  }
}

module.exports = {
  createUpdates,
  takeRestartNote,
  quietNow,
  macBundleOf,
  macZipOf,
  macSwapScript,
  CHECK_EVERY_MS,
};
