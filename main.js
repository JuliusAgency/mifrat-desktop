// Mifrat desktop: a window onto https://mifrat.com.
//
// The web app does the work; this shell adds what a browser tab cannot:
//   - a window and a taskbar/Dock icon, with the unread count on it;
//   - system notifications that open the right page when clicked;
//   - "Run on this computer": Claude Code in a terminal, in the project's
//     folder, on a Mifrat task (localRun.js);
//   - meeting recording: the microphone plus the computer's own sound (the
//     other side of a Zoom / Meet / Teams / WhatsApp call), with no bot joining
//     the call; the web app transcribes it and drafts the brief, tasks and spec
//     changes (src/features/meetings);
//   - the mifrat:// links for Google sign-in and passkeys;
//   - an offline page, and updates.
// The page reaches these through preload.js (window.mifratDesktop), and only
// when it is mifrat.com.
//
// Google refuses sign-in inside embedded browsers, so a navigation to
// accounts.google.com opens the system browser instead, through the web
// app's /google-app.html. That page marks the tab, and after Google the tab
// sends its answer to mifrat://google-auth?…. This app then loads
// /AppLogin?… in its own window, where the PKCE verifier waits, and the web
// app finishes the sign-in (the same hand-off the mobile hub app uses).
//
// Passkeys: on macOS this embedded Chromium cannot reach iCloud Keychain /
// Touch ID, so the web app runs the passkey step in the system browser
// (/passkey-app.html), which answers with mifrat://passkey?state=…&response=….
// This app hands that link to the page that is waiting for it, without
// reloading it (src/features/auth/api/desktopPasskey.js in the web app).

const {
  app,
  BrowserWindow,
  Menu,
  desktopCapturer,
  Notification,
  dialog,
  ipcMain,
  nativeImage,
  powerSaveBlocker,
  shell,
  session,
} = require("electron");
const path = require("node:path");
const systemAudio = require("./systemAudio");

const ORIGIN = "https://mifrat.com";
// Signed out, the web app sends this to its sign-in page.
const START = `${ORIGIN}/Dashboard`;
const HOSTS = new Set(["www.mifrat.com", "mifrat.com"]);
// Pages that run inside the app window (checkout, Apple's sign-in popup).
const IN_APP_HOSTS = new Set([
  "checkout.stripe.com",
  "billing.stripe.com",
  "appleid.apple.com",
]);
const PROTOCOL = "mifrat";
const RELEASES = "https://github.com/JuliusAgency/mifrat-desktop/releases";

/** @type {BrowserWindow | null} */
let win = null;
/** A mifrat:// link that arrived before the window existed. */
let pendingLink = null;
/** A meeting is being recorded (the page says so through the bridge). */
let recording = false;
let awakeId = -1;
/** Until when the next screen-capture request may take the computer's sound. */
let systemAudioArmedUntil = 0;

const parse = (url) => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};
const isMifrat = (url) => {
  const u = parse(url);
  return !!u && u.protocol === "https:" && HOSTS.has(u.hostname);
};
const isInApp = (url) => {
  const u = parse(url);
  return !!u && u.protocol === "https:" && IN_APP_HOSTS.has(u.hostname);
};
const isGoogleSignIn = (url) =>
  parse(url)?.origin === "https://accounts.google.com";
const openExternal = (url) => {
  const u = parse(url);
  if (u && ["https:", "http:", "mailto:"].includes(u.protocol))
    shell.openExternal(u.href);
};
/** A same-site path such as "/ProjectManagement?id=1" (never "//host"). */
const sitePath = (value) =>
  typeof value === "string" &&
  value.startsWith("/") &&
  !value.startsWith("//") &&
  !value.includes("\\") &&
  value.length < 2000
    ? value
    : "";

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Opens a path of the web app without reloading it (React Router listens to popstate). */
function openPath(target) {
  const where = sitePath(target);
  if (!win || !where) return;
  if (!isMifrat(win.webContents.getURL())) {
    win.loadURL(`${ORIGIN}${where}`);
    return;
  }
  win.webContents
    .executeJavaScript(
      `history.pushState(null, "", ${JSON.stringify(where)}); dispatchEvent(new PopStateEvent("popstate"));`,
    )
    .catch(() => win?.loadURL(`${ORIGIN}${where}`));
}

// ---- Single instance + mifrat:// links -------------------------------------

if (process.defaultApp && process.argv.length >= 2)
  app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [
    path.resolve(process.argv[1]),
  ]);
else app.setAsDefaultProtocolClient(PROTOCOL);

if (!app.requestSingleInstanceLock()) app.quit();

/**
 * mifrat://google-auth?state=…&code=… → load /AppLogin?state=…&code=…
 * mifrat://passkey?…                   → hand the link to the waiting page
 * mifrat://open?path=/…                → open that page
 */
function handleLink(link) {
  const u = parse(link);
  if (!u || u.protocol !== `${PROTOCOL}:`) return;
  if (!win) {
    pendingLink = link;
    // macOS keeps running with no window: open one for the link.
    if (app.isReady()) createWindow();
    return;
  }
  if (u.hostname === "google-auth") win.loadURL(`${ORIGIN}/AppLogin${u.search}`);
  if (u.hostname === "passkey" && isMifrat(win.webContents.getURL()))
    win.webContents
      .executeJavaScript(
        `window.dispatchEvent(new CustomEvent("mifrat-desktop-link", { detail: ${JSON.stringify(u.href)} }))`,
      )
      .catch(() => {});
  if (u.hostname === "open") openPath(u.searchParams.get("path"));
  showWindow();
}

// Windows/Linux: the link arrives as an argument of a second launch.
app.on("second-instance", (_event, argv) => {
  const link = argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
  if (link) handleLink(link);
  else showWindow();
});
// macOS: the link arrives as an event (also before "ready").
app.on("open-url", (event, link) => {
  event.preventDefault();
  handleLink(link);
});

// ---- Window ------------------------------------------------------------------

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 900,
    minHeight: 600,
    title: "Mifrat",
    icon: path.join(__dirname, "build", "icon.png"),
    // The web app's background, so there is no white flash before it paints.
    backgroundColor: "#f5f5f7",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      // Keep compiled JavaScript between launches: faster starts.
      v8CacheOptions: "bypassHeatCheck",
    },
  });
  win.once("ready-to-show", () => win.show());
  win.on("focus", () => win?.flashFrame(false));
  // Closing the window mid-meeting would lose the part not yet transcribed.
  win.on("close", (event) => {
    if (!recording) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning",
      buttons: ["Keep recording", "Close anyway"],
      defaultId: 0,
      cancelId: 0,
      message: "A meeting is being recorded",
      detail:
        "Stop the recording in Mifrat first, so the end of the meeting is transcribed.",
    });
    if (choice === 0) event.preventDefault();
    else setRecording(false);
  });
  win.on("closed", () => {
    win = null;
  });

  const contents = win.webContents;

  contents.on("will-navigate", (event, url) => {
    if (isMifrat(url) || isInApp(url)) return;
    event.preventDefault();
    if (isGoogleSignIn(url))
      shell.openExternal(
        `${ORIGIN}/google-app.html?to=${encodeURIComponent(url)}`,
      );
    else openExternal(url);
  });

  contents.setWindowOpenHandler(({ url }) => {
    // Apple's sign-in popup talks back to its opener: keep it in the app.
    if (isInApp(url))
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 520,
          height: 720,
          autoHideMenuBar: true,
          webPreferences: { contextIsolation: true, sandbox: true },
        },
      };
    if (isGoogleSignIn(url))
      shell.openExternal(
        `${ORIGIN}/google-app.html?to=${encodeURIComponent(url)}`,
      );
    else openExternal(url);
    return { action: "deny" };
  });

  // No connection and nothing cached by the web app's service worker: a local
  // page that comes back by itself once the connection does.
  contents.on("did-fail-load", (_e, code, _desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* aborted, e.g. a redirect */) return;
    win.loadFile(path.join(__dirname, "offline.html"), {
      query: { retry: isMifrat(url) ? url : START },
    });
  });

  const first = pendingLink;
  pendingLink = null;
  win.loadURL(START);
  if (first) contents.once("did-finish-load", () => handleLink(first));
}

// ---- Bridge for the web page (preload.js) -------------------------------------

/** Every call must come from mifrat.com in the main window's top frame. */
const trusted = (event) =>
  !!win &&
  event.sender === win.webContents &&
  event.senderFrame === win.webContents.mainFrame &&
  isMifrat(event.senderFrame.url);

// Windows has no number on the taskbar icon: a dot on it instead.
let overlayDot = null;
function dot() {
  if (overlayDot) return overlayDot;
  const size = 16;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const inside = (x - 7.5) ** 2 + (y - 7.5) ** 2 <= 49;
      const i = (y * size + x) * 4;
      // BGRA: Mifrat violet #7c3aed.
      pixels[i] = 0xed;
      pixels[i + 1] = 0x3a;
      pixels[i + 2] = 0x7c;
      pixels[i + 3] = inside ? 255 : 0;
    }
  overlayDot = nativeImage.createFromBitmap(pixels, { width: size, height: size });
  return overlayDot;
}

function setRecording(on) {
  recording = !!on;
  if (!recording) systemAudio.stopTap();
  if (recording && awakeId < 0)
    awakeId = powerSaveBlocker.start("prevent-app-suspension");
  if (!recording && awakeId >= 0) {
    powerSaveBlocker.stop(awakeId);
    awakeId = -1;
  }
}

/** Tells the page to run a command (e.g. the menu's "Record a meeting"). */
function sendCommand(command) {
  if (!win || !isMifrat(win.webContents.getURL())) return;
  showWindow();
  win.webContents
    .executeJavaScript(
      `window.dispatchEvent(new CustomEvent("mifrat-desktop-command", { detail: ${JSON.stringify(command)} }))`,
    )
    .catch(() => {});
}

// The computer's own sound for meeting recordings.
// - macOS 14.2+: Apple's Core Audio tap (systemAudio.js), streamed to the page
//   as PCM; only the "System Audio Recording" permission, no Screen Recording.
// - Windows, and older Macs: Chromium's screen-capture request. This answers
//   one only right after the page asked for system audio through the bridge,
//   from mifrat.com, and gives it the sound plus a screen track the page
//   stops at once (nothing of the screen is recorded). Windows supports it
//   natively; an older Mac needs Screen Recording permission and the Chromium
//   features enabled at the bottom.
function setupSystemAudio() {
  session.defaultSession.setDisplayMediaRequestHandler(
    async (request, callback) => {
      const armed = Date.now() < systemAudioArmedUntil;
      systemAudioArmedUntil = 0;
      if (!armed || !isMifrat(request.frame?.url || "")) return callback({});
      try {
        const [screen] = await desktopCapturer.getSources({ types: ["screen"] });
        if (!screen) return callback({});
        callback({ video: screen, audio: "loopback" });
      } catch {
        callback({});
      }
    },
  );
}

function setupBridge() {
  ipcMain.on("mifrat:version", (event) => {
    event.returnValue = app.getVersion();
  });

  ipcMain.on("mifrat:badge", (event, count) => {
    if (!trusted(event)) return;
    const n = Math.max(0, Math.min(9999, Math.floor(Number(count) || 0)));
    if (process.platform === "win32")
      win?.setOverlayIcon(n ? dot() : null, n ? `${n} unread` : "");
    else app.setBadgeCount(n);
  });

  ipcMain.on("mifrat:notify", (event, payload) => {
    if (!trusted(event) || !Notification.isSupported()) return;
    const title = String(payload?.title || "").slice(0, 200);
    if (!title) return;
    const note = new Notification({
      title,
      body: String(payload?.body || "").slice(0, 500),
      silent: false,
    });
    const target = sitePath(payload?.path);
    note.on("click", () => {
      showWindow();
      if (target) openPath(target);
    });
    note.show();
    if (win && !win.isFocused()) win.flashFrame(true);
  });

  ipcMain.handle("mifrat:system-audio", (event) => {
    if (!trusted(event)) return { ok: false };
    if (systemAudio.tapSupported()) {
      const contents = win.webContents;
      systemAudio.startTap(
        (chunk) => {
          if (!contents.isDestroyed())
            contents.send("mifrat:system-audio-pcm", chunk);
        },
        (reason) => {
          if (!contents.isDestroyed())
            contents.send("mifrat:system-audio-end", reason);
        },
      );
      return {
        ok: true,
        platform: process.platform,
        mode: "pcm",
        sampleRate: systemAudio.SAMPLE_RATE,
      };
    }
    systemAudioArmedUntil = Date.now() + 10_000;
    return { ok: true, platform: process.platform, mode: "display" };
  });

  ipcMain.on("mifrat:system-audio-stop", (event) => {
    if (trusted(event)) systemAudio.stopTap();
  });

  ipcMain.on("mifrat:recording", (event, on) => {
    if (trusted(event)) setRecording(on);
  });

  ipcMain.handle("mifrat:run-local", async (event, req) => {
    if (!trusted(event)) return { ok: false, reason: "refused" };
    return require("./localRun").runLocal(win, req || {});
  });

  ipcMain.handle("mifrat:local-folder", (event, projectId) => {
    if (!trusted(event)) return "";
    return require("./localRun").folderFor(String(projectId || ""));
  });
}

// ---- Permissions -------------------------------------------------------------

function setupPermissions() {
  const allowed = new Set([
    "notifications",
    "clipboard-sanitized-write",
    "clipboard-read",
    "media",
    "fullscreen",
    // Meeting recording's system audio; setupSystemAudio() still answers
    // only a request the page armed through the bridge a moment before.
    "display-capture",
  ]);
  session.defaultSession.setPermissionRequestHandler(
    (contents, permission, callback) =>
      callback(allowed.has(permission) && isMifrat(contents.getURL())),
  );
}

// ---- Updates -----------------------------------------------------------------
// Windows, and a Mac build signed with a Developer ID, download and install on
// quit. An ad-hoc signed Mac app cannot replace itself, so it only checks and
// offers the new download. Loaded after the window shows, off the start path.

function setupUpdates() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require("electron-updater");
  autoUpdater.on("error", () => {
    /* offline or no release yet: try again next launch */
  });
  const { mifratMacSigned } = require("./package.json");
  if (process.platform === "darwin" && !mifratMacSigned) {
    autoUpdater.autoDownload = false;
    autoUpdater.on("update-available", async (info) => {
      const { response } = await dialog.showMessageBox({
        type: "info",
        buttons: ["Download", "Later"],
        defaultId: 0,
        message: `Mifrat ${info.version} is available`,
        detail: "Download the new version and drag it to Applications.",
      });
      if (response === 0)
        shell.openExternal(
          `${RELEASES}/latest/download/Mifrat-mac-${process.arch}.dmg`,
        );
    });
    autoUpdater.checkForUpdates().catch(() => {});
  } else {
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  }
}

// ---- Menu (macOS needs one for copy/paste and Cmd+Q) -------------------------

function setupMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : [{ role: "fileMenu" }]),
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Meeting",
      submenu: [
        {
          label: "Record a meeting",
          accelerator: "CmdOrCtrl+Shift+M",
          click: () => sendCommand("meeting"),
        },
      ],
    },
    {
      label: "Navigate",
      submenu: [
        {
          label: "Back",
          accelerator: isMac ? "Cmd+[" : "Alt+Left",
          click: () => win?.webContents.navigationHistory.goBack(),
        },
        {
          label: "Forward",
          accelerator: isMac ? "Cmd+]" : "Alt+Right",
          click: () => win?.webContents.navigationHistory.goForward(),
        },
        {
          label: "Home",
          click: () => win?.loadURL(START),
        },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        {
          label: "What the desktop app can do",
          click: () => sendCommand("features"),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---- Start -------------------------------------------------------------------

// The web app reads this tag (src/lib/desktopApp.js) to show the installed
// version in Settings instead of the download buttons.
app.userAgentFallback = `${app.userAgentFallback} MifratDesktop/${app.getVersion()}`;
// Windows shows this name on notifications.
app.setAppUserModelId("com.mifrat.desktop");
// macOS: let screen capture carry the computer's sound (meeting recording).
// Without these Chromium features a Mac records the microphone only.
if (process.platform === "darwin")
  app.commandLine.appendSwitch(
    "enable-features",
    "MacLoopbackAudioForScreenShare,MacSckSystemAudioLoopbackOverride,MacCatapLoopbackAudioForScreenShare",
  );

app.whenReady().then(() => {
  // Open the connection to mifrat.com while the window is being built.
  session.defaultSession.preconnect({ url: ORIGIN, numSockets: 2 });
  setupPermissions();
  setupSystemAudio();
  setupBridge();
  // Windows: a cold start from a mifrat:// link has it in argv.
  const coldLink = process.argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
  if (coldLink) pendingLink = coldLink;
  createWindow();
  setupMenu();
  win.once("ready-to-show", () => setTimeout(setupUpdates, 3000));
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", (event) => {
  if (!recording || !win) return;
  // Cmd+Q mid-meeting: the window's close guard asks first.
  event.preventDefault();
  win.close();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
