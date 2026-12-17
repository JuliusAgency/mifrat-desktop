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
//   - the floating button, the tray icon's quick panel and the quick chat
//     window (overlay.js), live meeting captions in them, and an offer to
//     transcribe when a call starts (callWatch.js) or a meeting is due;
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
  powerMonitor,
  powerSaveBlocker,
  shell,
  session,
} = require("electron");
const path = require("node:path");
const systemAudio = require("./systemAudio");
const { createOverlay } = require("./overlay");
const { createDictation } = require("./dictation");
const { watchCalls } = require("./callWatch");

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
/**
 * The page's meeting control is up (it said so through the bridge): a
 * command can reach it. Until then a command waits here.
 */
let pageReady = false;
/** @type {null | { command: string, timer: NodeJS.Timeout }} */
let pendingCommand = null;
let awakeId = -1;
/** Until when the next screen-capture request may take the computer's sound. */
let systemAudioArmedUntil = 0;
/** Quitting for real (the menu, the tray, an update): closing no longer hides. */
let quitting = false;
/** The answer to "Some changes are not saved yet", for the quit in progress. */
let unsavedAnswer = null;
/** @type {ReturnType<typeof createOverlay> | null} */
let overlay = null;
/** Dictation anywhere (dictation.js). */
/** @type {ReturnType<typeof createDictation> | null} */
let dictation = null;
/** Claude Code / Codex sessions run from the Local work page (localSessions.js). */
let localSessions = null;
function sessions() {
  if (!localSessions)
    localSessions = require("./localSessions").createLocalSessions({
      emit: (payload) => {
        if (win && !win.isDestroyed() && isMifrat(win.webContents.getURL()))
          win.webContents.send("mifrat:session-event", payload);
      },
      folderFor: (projectId) => require("./localRun").folderFor(projectId),
      pickFolder: (owner, name) => require("./localRun").pickFolder(owner, name),
    });
  return localSessions;
}
/** The calling apps using the microphone now (callWatch.js). */
let activeCalls = [];
/** The recording started while a call was on: offer to stop when it ends. */
let recordingDuringCall = false;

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
  if (!win) return createWindow({ show: true });
  // The floating button may be holding it back from the focus (overlay.js).
  overlay?.releaseMain();
  if (win.isMinimized()) win.restore();
  win.show();
  // macOS brings the window forward but leaves another app active when
  // Mifrat asks from the background (Open Mifrat on the floating button).
  if (process.platform === "darwin") app.focus({ steal: true });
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

/** @param {{ show?: boolean }} [options] */
function createWindow({ show = true } = {}) {
  pageReady = false;
  dictation?.setPageReady(false);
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
      // Hidden by the clock it still records, reminds and notifies on time.
      backgroundThrottling: false,
    },
  });
  if (show) win.once("ready-to-show", () => win?.show());
  // Mifrat in front has its own meeting control and chat: the floating button
  // steps aside (it covered the page and showed the meeting twice) and comes
  // back when another app is in front.
  win.on("focus", () => {
    win?.flashFrame(false);
    overlay?.setMainActive(true);
  });
  for (const away of ["blur", "hide", "minimize"])
    win.on(away, () => overlay?.setMainActive(false));
  // Closing the window hides it: Mifrat keeps running by the clock (the
  // floating button, reminders, call offers, a meeting being recorded).
  // Quit from the tray menu or the app menu.
  win.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
    overlay?.closeHint();
  });
  win.on("closed", () => {
    win = null;
  });

  const contents = win.webContents;

  guardContents(contents);
  // A reload or a new page: the meeting control is not up until it says so.
  contents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      pageReady = false;
      dictation?.setPageReady(false);
    }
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

/** What a Mifrat window may open: mifrat.com stays, the rest goes outside. */
function guardContents(contents) {
  // A page with unsaved changes (a design, a document, a draft) answers
  // "beforeunload". Electron then cancels the quit without a word, and
  // Mifrat stayed open. Quitting asks once instead.
  contents.on("will-prevent-unload", (event) => {
    if (!quitting) return;
    if (updateRestart) {
      // A restart for an update never asks: the page keeps its changes
      // and the update waits for a better moment.
      updateRestart = false;
      quitting = false;
      updates?.restartCancelled();
      return;
    }
    if (unsavedAnswer === null) {
      const owner = BrowserWindow.fromWebContents(contents);
      const options = {
        type: "warning",
        buttons: ["Quit anyway", "Cancel"],
        defaultId: 0,
        cancelId: 1,
        message: "Some changes are not saved yet",
        detail: "Quit Mifrat anyway? Changes not saved yet will be lost.",
      };
      const choice =
        owner && owner.isVisible()
          ? dialog.showMessageBoxSync(owner, options)
          : dialog.showMessageBoxSync(options);
      unsavedAnswer = choice === 0;
      // Asked once per quit; every other window gets the same answer.
      setTimeout(() => {
        unsavedAnswer = null;
      }, 2000);
      if (!unsavedAnswer) quitting = false;
    }
    if (unsavedAnswer) event.preventDefault();
  });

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
}

// ---- Bridge for the web page (preload.js) -------------------------------------

/** Every call must come from mifrat.com in the main window's top frame. */
const trusted = (event) =>
  !!win &&
  event.sender === win.webContents &&
  event.senderFrame === win.webContents.mainFrame &&
  isMifrat(event.senderFrame.url);

/** mifrat.com in the top frame of any Mifrat window (the quick chat too). */
const fromMifratWindow = (event) =>
  !!BrowserWindow.fromWebContents(event.sender) &&
  event.senderFrame === event.sender.mainFrame &&
  isMifrat(event.senderFrame.url);

// Windows has no number on the taskbar icon: a dot on it instead.
let overlayDot = null;
function dot() {
  if (overlayDot) return overlayDot;
  const size = 16;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = (x - 7.5) ** 2 + (y - 7.5) ** 2;
      const i = (y * size + x) * 4;
      // BGRA: an ink dot (#1d1d1f) with a white rim, so it reads on light
      // and dark taskbars alike. Mifrat is monochrome; no brand colour.
      const ink = d <= 30;
      pixels[i] = ink ? 0x1f : 0xff;
      pixels[i + 1] = ink ? 0x1d : 0xff;
      pixels[i + 2] = ink ? 0x1d : 0xff;
      pixels[i + 3] = d <= 49 ? 255 : 0;
    }
  overlayDot = nativeImage.createFromBitmap(pixels, { width: size, height: size });
  return overlayDot;
}

function setRecording(on) {
  if (!!on && !recording) recordingDuringCall = activeCalls.length > 0;
  recording = !!on;
  if (!recording) systemAudio.stopTap();
  if (recording && awakeId < 0)
    awakeId = powerSaveBlocker.start("prevent-app-suspension");
  if (!recording && awakeId >= 0) {
    powerSaveBlocker.stop(awakeId);
    awakeId = -1;
  }
}

/**
 * Tells the page to run a command (the menu's "Record a meeting", the
 * floating button's Transcribe). `show: false` leaves the window where it is,
 * so recording starts without covering the call. Sent as a user gesture:
 * capturing the computer's sound needs one.
 */
function sendCommand(command, { show = true } = {}) {
  if (!win) createWindow({ show });
  else if (show) showWindow();
  const contents = win.webContents;
  const loading = contents.isLoading() || !contents.getURL();
  // The offline page or a site outside Mifrat: only the window can help.
  if (!loading && !isMifrat(contents.getURL())) {
    showWindow();
    return;
  }
  if (pageReady) {
    dispatchCommand(command);
    return;
  }
  // The page is still coming up: the command waits for its meeting control.
  // A page that never brings one up (signed out) gets the window, so the
  // person sees why nothing started.
  if (pendingCommand) clearTimeout(pendingCommand.timer);
  pendingCommand = {
    command,
    timer: setTimeout(() => {
      const waiting = pendingCommand;
      pendingCommand = null;
      if (!waiting) return;
      dispatchCommand(waiting.command);
      showWindow();
    }, 15_000),
  };
}

/** Runs a command in the page, as a user gesture (the computer's sound needs one). */
function dispatchCommand(command) {
  win?.webContents
    .executeJavaScript(
      `window.dispatchEvent(new CustomEvent("mifrat-desktop-command", { detail: ${JSON.stringify(command)} }))`,
      true,
    )
    .catch(() => {});
}

/**
 * A dictation command for the page (dictation.js): start, stop or cancel.
 * The window stays where it is (hidden, or behind the app the person types
 * in); a page that is not there (signed out, offline) never answers, and
 * dictation.js says so on the pill.
 * @param {object} command
 */
function sendDictation(command) {
  if (!win) createWindow({ show: false });
  const contents = win.webContents;
  if (contents.isLoading() || !isMifrat(contents.getURL())) return;
  dispatchCommand(command);
}

/** A call started or ended (callWatch.js): offer to start or stop. */
function onCalls(calls) {
  const before = activeCalls;
  activeCalls = calls;
  if (!overlay) return;
  const t = overlay.strings();
  const started = calls.filter((name) => !before.includes(name));
  if (started.length && !recording && overlay.detectCalls()) {
    const name = started[0];
    overlay.suggest({
      kind: "call",
      title:
        name === "browser"
          ? t.browserUsingMic
          : t.usingMic.replace("{app}", name),
      detail: t.transcribeCall,
    });
  }
  if (!calls.length) {
    if (overlay.suggestion()?.kind === "call") overlay.clearSuggestion();
    if (recording && recordingDuringCall)
      overlay.suggest({
        kind: "call-ended",
        title: t.callEnded,
        detail: t.stopTranscribing,
      });
  }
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

  // The page's meeting control is up: a command kept while it loaded goes
  // now; a meeting that was being recorded when the page reloaded goes on.
  ipcMain.on("mifrat:meeting-mounted", (event) => {
    if (!trusted(event)) return;
    pageReady = true;
    const waiting = pendingCommand;
    pendingCommand = null;
    if (waiting) {
      clearTimeout(waiting.timer);
      dispatchCommand(waiting.command);
    } else if (recording) dispatchCommand("meeting-continue");
  });

  // Dictation: the page's control is up, and its news about one dictation
  // (listening and the voice level, writing it down, the text, a failure).
  ipcMain.on("mifrat:dictation-mounted", (event) => {
    if (trusted(event)) dictation?.setPageReady(true);
  });
  ipcMain.on("mifrat:dictation-state", (event, update) => {
    if (!trusted(event) || !update || typeof update !== "object") return;
    dictation?.fromPage({
      id: String(update.id || "").slice(0, 40),
      phase: String(update.phase || ""),
      level: Number(update.level) || 0,
      text: String(update.text || "").slice(0, 20_000),
      reason: String(update.reason || "").slice(0, 40),
    });
  });

  // The meeting's phase, clock and latest words, for the floating button.
  ipcMain.on("mifrat:meeting-state", (event, update) => {
    if (!trusted(event) || !overlay) return;
    const phase = String(update?.phase || "idle");
    overlay.setMeeting(
      {
        phase,
        seconds: Math.max(0, Math.floor(Number(update?.seconds) || 0)),
        line: String(update?.line || "").slice(-240),
        hasSystemAudio: !!update?.hasSystemAudio,
        // The page can keep the person's own note of a moment (Note this).
        canNote: !!update?.canNote,
      },
      String(update?.lang || "").slice(0, 5),
    );
  });

  // A task or a note Julius heard in the meeting, or the person's own
  // "Note this": a short chip out of the floating button.
  ipcMain.on("mifrat:meeting-mark", (event, mark) => {
    if (!trusted(event) || !overlay) return;
    const text = String(mark?.text || "").trim();
    if (!text) return;
    overlay.chip({
      kind: "mark",
      label: String(mark?.label || "").slice(0, 40),
      text: text.slice(0, 200),
    });
  });

  // A meeting reminder (the floating button offers to transcribe it), or a
  // meeting just saved (it offers to open it).
  ipcMain.on("mifrat:suggest-meeting", (event, offer) => {
    if (!trusted(event) || !overlay) return;
    // Julius's answer during the meeting (the page's liveAssist); every
    // other offer waits until no meeting is being recorded.
    const answer = offer?.kind === "answer";
    if (recording && !answer) return;
    overlay.suggest({
      kind: answer
        ? "answer"
        : offer?.kind === "meeting-saved"
          ? "meeting-saved"
          : "calendar",
      title: String(offer?.title || ""),
      detail: String(offer?.detail || ""),
      path: sitePath(offer?.path) || undefined,
    });
  });

  // The quick chat window opens Mifrat pages in the main window.
  ipcMain.on("mifrat:open-in-main", (event, target) => {
    if (!fromMifratWindow(event)) return;
    const where = sitePath(target);
    if (!where) return;
    showWindow();
    openPath(where);
  });

  // The quick chat page has no window frame: its close button hides it.
  ipcMain.on("mifrat:hide-chat", (event) => {
    if (!fromMifratWindow(event)) return;
    overlay?.hideChat();
  });

  ipcMain.handle("mifrat:run-local", async (event, req) => {
    if (!trusted(event)) return { ok: false, reason: "refused" };
    return require("./localRun").runLocal(win, req || {});
  });

  // "Run the flow on this computer": the flow the page names, walked by
  // the Julius plugin's julius-flow skill (localRun.js asks first), in a
  // Claude Code chat of this app; the page opens it by the returned localId.
  ipcMain.handle("mifrat:run-flow-local", async (event, req) => {
    if (!trusted(event)) return { ok: false, reason: "refused" };
    return require("./localRun").runFlowLocal(win, req || {}, (chat) =>
      sessions().start(chat),
    );
  });

  ipcMain.handle("mifrat:local-folder", (event, projectId) => {
    if (!trusted(event)) return "";
    return require("./localRun").folderFor(String(projectId || ""));
  });

  // Julius chat context from the project's folder (localContext.js): its map
  // and the files the person picks. The quick chat window may ask too.
  ipcMain.handle("mifrat:local-tree", (event, projectId) => {
    if (!fromMifratWindow(event)) return { folder: "", files: [] };
    return require("./localContext").tree(String(projectId || ""));
  });
  ipcMain.handle("mifrat:local-read", (event, projectId, paths) => {
    if (!fromMifratWindow(event)) return { files: [], skipped: [] };
    return require("./localContext").read(String(projectId || ""), paths);
  });
  // Local work (1.6.0): Claude Code / Codex sessions. Only the main window
  // drives them; the page sends text and choices, never commands or paths.
  ipcMain.handle("mifrat:session-agents", (event) =>
    trusted(event) ? sessions().agents() : { claude: false, codex: false },
  );
  ipcMain.handle("mifrat:session-list", (event) =>
    trusted(event) ? sessions().list() : [],
  );
  ipcMain.handle("mifrat:session-read", (event, id) =>
    trusted(event) ? sessions().read(String(id || "")) : null,
  );
  ipcMain.handle("mifrat:session-start", (event, req) =>
    trusted(event) ? sessions().start(req || {}) : { ok: false, reason: "refused" },
  );
  ipcMain.handle("mifrat:session-send", (event, id, text) =>
    trusted(event) ? sessions().send(String(id || ""), String(text || "")) : { ok: false },
  );
  ipcMain.handle("mifrat:session-answer", (event, id, askId, decision) =>
    trusted(event)
      ? sessions().answer(String(id || ""), String(askId || ""), String(decision || ""))
      : { ok: false },
  );
  ipcMain.handle("mifrat:session-stop", (event, id) =>
    trusted(event) ? sessions().stop(String(id || "")) : { ok: false },
  );
  ipcMain.handle("mifrat:session-close", (event, id) =>
    trusted(event) ? sessions().close(String(id || "")) : { ok: false },
  );
  ipcMain.handle("mifrat:session-rename", (event, id, title) =>
    trusted(event)
      ? sessions().rename(String(id || ""), String(title || ""))
      : { ok: false },
  );
  ipcMain.handle("mifrat:session-tags", (event, id, tags) =>
    trusted(event)
      ? sessions().setTags(String(id || ""), Array.isArray(tags) ? tags.map(String) : [])
      : { ok: false },
  );
  ipcMain.handle("mifrat:session-folders", (event) =>
    trusted(event) ? sessions().folders() : [],
  );
  ipcMain.handle("mifrat:session-choose-folder", (event) =>
    trusted(event)
      ? sessions().chooseFolder(BrowserWindow.fromWebContents(event.sender))
      : null,
  );
  ipcMain.handle("mifrat:session-remove", (event, id) =>
    trusted(event) ? sessions().remove(String(id || "")) : { ok: false },
  );

  ipcMain.handle("mifrat:local-choose", (event, projectId, projectName) => {
    if (!fromMifratWindow(event)) return "";
    const owner = BrowserWindow.fromWebContents(event.sender);
    return require("./localContext").choose(owner, projectId, projectName);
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
// updates.js: checks every 2 hours, downloads in the background, installs when
// Mifrat quits and restarts by itself when nobody is using it (no meeting, no
// call, no local session, the computer idle). An ad-hoc signed Mac swaps its
// own bundle from the release zip. Loaded after the window shows.

/** @type {ReturnType<typeof import("./updates").createUpdates> | null} */
let updates = null;
/** The quit in progress is an update restart (not the person's quit). */
let updateRestart = false;

function setupUpdates() {
  if (!app.isPackaged || updates) return;
  const fs = require("node:fs");
  const os = require("node:os");
  const crypto = require("node:crypto");
  const { spawn, execFile } = require("node:child_process");
  const { createUpdates } = require("./updates");
  updates = createUpdates({
    app,
    path,
    fs,
    os,
    powerMonitor,
    autoUpdater: () => require("electron-updater").autoUpdater,
    macSigned: !!require("./package.json").mifratMacSigned,
    releases: RELEASES,
    download: (url, file) => downloadFile(url, file),
    sha512: (file) =>
      new Promise((resolve, reject) => {
        const hash = crypto.createHash("sha512");
        fs.createReadStream(file)
          .on("data", (chunk) => hash.update(chunk))
          .on("error", reject)
          .on("end", () => resolve(hash.digest("base64")));
      }),
    run: (cmd, args) =>
      new Promise((resolve, reject) =>
        execFile(cmd, args, (error) => (error ? reject(error) : resolve())),
      ),
    spawnDetached: (cmd, args) =>
      spawn(cmd, args, { detached: true, stdio: "ignore" }).unref(),
    busy: () =>
      recording ||
      !!dictation?.busy() ||
      activeCalls.length > 0 ||
      !!localSessions
        ?.list()
        .some((s) => s.status === "running" || s.status === "waiting"),
    windowVisible: () => !!win && !win.isDestroyed() && win.isVisible(),
    onReady: (version) => {
      overlay?.setUpdate(version);
      setupMenu();
    },
    // No way to swap the bundle (an app folder the person cannot write to):
    // the download, as before.
    onFallback: (info) => offerMacDownload(info),
    beforeRestart: () => {
      updateRestart = true;
    },
  });
  updates.start();
}

/** Downloads a release file, following GitHub's redirect to its storage. */
function downloadFile(url, file) {
  const fs = require("node:fs");
  const { net } = require("electron");
  return new Promise((resolve, reject) => {
    const request = net.request({ url, redirect: "follow" });
    request.on("response", (response) => {
      if (response.statusCode !== 200) {
        reject(new Error(`download ${response.statusCode}`));
        return;
      }
      const out = fs.createWriteStream(file);
      response.on("data", (chunk) => out.write(chunk));
      response.on("end", () => out.end(resolve));
      response.on("error", reject);
    });
    request.on("error", reject);
    request.end();
  });
}

let macDownloadOffered = false;
async function offerMacDownload(info) {
  if (macDownloadOffered) return;
  macDownloadOffered = true;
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
        {
          label: "Live transcript and past meetings",
          click: () => {
            showWindow();
            openPath("/Meetings");
          },
        },
        { type: "separator" },
        {
          label: "Ask Julius",
          accelerator: "CmdOrCtrl+Shift+J",
          click: () => overlay?.openChat(),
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
        ...(updates?.ready()
          ? [
              { type: "separator" },
              {
                label: `Restart to update (${updates.ready().version})`,
                click: () => updates?.restart(),
              },
            ]
          : []),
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
  const restartNote = require("./updates").takeRestartNote({
    fs: require("node:fs"),
    path,
    userData: app.getPath("userData"),
  });
  createWindow({ show: !(restartNote.hidden && !coldLink) });
  setupMenu();
  overlay = createOverlay({
    origin: ORIGIN,
    preload: path.join(__dirname, "preload.js"),
    isMifrat,
    guardContents,
    showMain: showWindow,
    mainWindow: () => win,
    command: sendCommand,
    openPath: (target) => openPath(target),
    restartToUpdate: () => updates?.restart(),
    extraMenu: () => dictation?.menuItems() || [],
    dictation: () => dictation,
  });
  dictation = createDictation({
    lang: () => overlay?.lang() || "",
    command: sendDictation,
    rebuildMenu: () => overlay?.rebuildTrayMenu(),
    button: (view) => overlay?.setDictation(view) ?? false,
    chip: (chip) => overlay?.chip(chip) ?? false,
  });
  overlay.start();
  dictation.start();
  app.once("will-quit", () => dictation?.shutdown());
  const stopCalls = watchCalls(onCalls);
  app.once("will-quit", stopCalls);
  app.once("will-quit", () => localSessions?.shutdown());
  // A ready Mac update goes in on the way out (updates.js).
  app.once("will-quit", () => updates?.onQuit());
  app.once("will-quit", () => {
    overlay?.destroy();
    // Nothing may keep Mifrat running once it is quitting.
    setTimeout(() => app.exit(0), 4000).unref();
  });
  // ready-to-show fires for a hidden window too.
  win.once("ready-to-show", () => setTimeout(setupUpdates, 3000));
  // The Dock icon (or a second launch) brings the window back.
  // Not when a press on the floating button made Mifrat the active app (Mac):
  // nothing on the button opens Mifrat except Open Mifrat.
  app.on("activate", () => {
    if (!overlay?.engaged()) showWindow();
  });
});

app.on("before-quit", (event) => {
  if (recording && win && !quitting) {
    // Quitting mid-meeting would lose the part not yet transcribed.
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning",
      buttons: ["Keep recording", "Quit anyway"],
      defaultId: 0,
      cancelId: 0,
      message: "A meeting is being recorded",
      detail:
        "Stop the recording in Mifrat first, so the end of the meeting is transcribed.",
    });
    if (choice === 0) {
      event.preventDefault();
      return;
    }
    setRecording(false);
  }
  quitting = true;
  // The tray goes at "will-quit": a quit cancelled on the way (unsaved
  // changes) keeps it, so Mifrat can still be quit from there.
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
