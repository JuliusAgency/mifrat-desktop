// Mifrat desktop: a window onto https://mifrat.com.
//
// The web app does the work; this shell adds a window, a taskbar/Dock icon,
// the mifrat:// links for Google sign-in and passkeys, and updates.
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

const { app, BrowserWindow, Menu, dialog, shell, session } = require("electron");
const path = require("node:path");
const { autoUpdater } = require("electron-updater");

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
 */
function handleLink(link) {
  const u = parse(link);
  if (!u || u.protocol !== `${PROTOCOL}:`) return;
  if (!win) {
    pendingLink = link;
    return;
  }
  if (u.hostname === "google-auth") win.loadURL(`${ORIGIN}/AppLogin${u.search}`);
  if (u.hostname === "passkey" && isMifrat(win.webContents.getURL()))
    win.webContents
      .executeJavaScript(
        `window.dispatchEvent(new CustomEvent("mifrat-desktop-link", { detail: ${JSON.stringify(u.href)} }))`,
      )
      .catch(() => {});
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// Windows/Linux: the link arrives as an argument of a second launch.
app.on("second-instance", (_event, argv) => {
  const link = argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
  if (link) handleLink(link);
  else if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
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
    backgroundColor: "#f5f5f7",
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });
  win.once("ready-to-show", () => win.show());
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

  // No connection: a local page with a retry button.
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

// ---- Permissions -------------------------------------------------------------

function setupPermissions() {
  const allowed = new Set([
    "notifications",
    "clipboard-sanitized-write",
    "clipboard-read",
    "media",
    "fullscreen",
  ]);
  session.defaultSession.setPermissionRequestHandler(
    (contents, permission, callback) =>
      callback(allowed.has(permission) && isMifrat(contents.getURL())),
  );
}

// ---- Updates -----------------------------------------------------------------
// Windows, and a Mac build signed with a Developer ID, download and install on
// quit. An ad-hoc signed Mac app cannot replace itself, so it only checks and
// offers the new download.

function setupUpdates() {
  if (!app.isPackaged) return;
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
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---- Start -------------------------------------------------------------------

// The web app reads this tag (src/lib/desktopApp.js) to show the installed
// version in Settings instead of the download buttons.
app.userAgentFallback = `${app.userAgentFallback} MifratDesktop/${app.getVersion()}`;

app.whenReady().then(() => {
  setupPermissions();
  setupMenu();
  // Windows: a cold start from a mifrat:// link has it in argv.
  const coldLink = process.argv.find((arg) => arg.startsWith(`${PROTOCOL}://`));
  if (coldLink) pendingLink = coldLink;
  createWindow();
  setupUpdates();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
