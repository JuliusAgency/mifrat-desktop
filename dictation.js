// Dictation anywhere: hold a key, speak, let go, and the words are typed
// into whatever app has the cursor (a mail, a chat, a document, the
// terminal). Mifrat's own page records and writes the text down (the
// web app's DesktopDictation: the microphone, Mifrat's transcription, and a
// light clean-up of fillers and self-corrections); this module watches the
// key, shows it in the floating button (overlay.js; its own pill when the
// button is turned off) and pastes the result.
//
// The key: a small native helper (native/keys-win.cs, native/keys-mac.swift)
// reports when the dictation key is pressed and let go, and types the paste
// shortcut. Hold it to talk; a short tap starts hands-free dictation, and the
// next press ends it. Esc cancels. There is no time limit: a long dictation
// is written down in parts while the person speaks (lib/dictationSession.js).
// Without the helper (it could not start, or macOS has not allowed it yet),
// Ctrl+Shift+Space / ⌥⇧Space toggles dictation instead and the text is left
// on the clipboard to paste. (Not ⌘⇧Space on a Mac: holding ⌘ with Space
// calls Siri.)
//
// The clipboard is borrowed for the paste and given back a moment later,
// unless something else was copied in between.
const {
  BrowserWindow,
  ClipboardItem,
  Menu,
  app,
  clipboard,
  globalShortcut,
  screen,
  shell,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { execFile, spawn } = require("node:child_process");

const mac = process.platform === "darwin";
/** MIFRAT_DICTATION_LOG=<file>: the key helper's lines and the paste, for support. */
const debug = process.env.MIFRAT_DICTATION_LOG
  ? (line) => {
      try {
        fs.appendFileSync(process.env.MIFRAT_DICTATION_LOG, `${new Date().toISOString()} ${line}\n`);
      } catch {
        /* a log is a convenience */
      }
    }
  : () => {};
const COMBOS = mac ? ["fn", "right-option", "right-command"] : ["ctrl+win", "right-alt", "right-ctrl"];
const FALLBACK = mac ? "Alt+Shift+Space" : "Control+Shift+Space";
/** A press shorter than this is a tap: hands-free dictation. */
const TAP_MS = 350;
/** The page must answer a start this fast, or it is not there (signed out). */
const PAGE_MS = 4000;
const PILL_W = 460;
const PILL_H = 60;

const STRINGS = {
  en: {
    menu: "Dictation",
    enabled: "Dictate anywhere ({key})",
    key: "Dictation key",
    clean: "Clean up the text",
    pasteLast: "Paste the last dictation",
    toFinish: "{key} to finish · Esc to cancel",
    signIn: "Open Mifrat and sign in to dictate",
    noMic: "Mifrat cannot use the microphone",
    nothing: "Nothing heard",
    failed: "Could not write it down. Try again",
    copied: "Copied. Press {paste} to paste",
    allowPaste: "Allow Mifrat in Accessibility to paste. Copied",
    allowKeys: "Allow Mifrat in Accessibility to dictate with {key}",
    allowAccess: "Dictation needs one permission: switch Mifrat on in Accessibility (the page that opened), then hold Fn",
    fnBusy: "macOS uses 🌐 / Fn too: in Keyboard settings set “Press 🌐 key to” to Do Nothing",
    "ctrl+win": "Ctrl+Win",
    "right-alt": "Right Alt",
    "right-ctrl": "Right Ctrl",
    fn: "Fn",
    "right-option": "Right Option",
    "right-command": "Right Command",
  },
  he: {
    menu: "הכתבה",
    enabled: "הכתבה בכל מקום ({key})",
    key: "מקש ההכתבה",
    clean: "לנקות את הטקסט",
    pasteLast: "להדביק את ההכתבה האחרונה",
    toFinish: "{key} לסיום · Esc לביטול",
    signIn: "פתחו את Mifrat והתחברו כדי להכתיב",
    noMic: "ל-Mifrat אין גישה למיקרופון",
    nothing: "לא נשמע כלום",
    failed: "לא הצלחנו לכתוב. נסו שוב",
    copied: "הועתק. {paste} להדבקה",
    allowPaste: "אשרו את Mifrat בנגישות כדי להדביק. הועתק",
    allowKeys: "אשרו את Mifrat בנגישות כדי להכתיב עם {key}",
    allowAccess: "להכתבה צריך הרשאה אחת: הפעילו את Mifrat בנגישות (בעמוד שנפתח), ואז החזיקו Fn",
    fnBusy: "גם macOS משתמש ב-🌐 / Fn: בהגדרות המקלדת הגדירו את „לחיצה על מקש 🌐” ל„לא לעשות דבר”",
    "ctrl+win": "Ctrl+Win",
    "right-alt": "Alt ימני",
    "right-ctrl": "Ctrl ימני",
    fn: "Fn",
    "right-option": "Option ימני",
    "right-command": "Command ימני",
  },
  ru: {
    menu: "Диктовка",
    enabled: "Диктовка везде ({key})",
    key: "Клавиша диктовки",
    clean: "Чистить текст",
    pasteLast: "Вставить последнюю диктовку",
    toFinish: "{key} — закончить · Esc — отмена",
    signIn: "Откройте Mifrat и войдите, чтобы диктовать",
    noMic: "Mifrat не может использовать микрофон",
    nothing: "Ничего не слышно",
    failed: "Не удалось записать. Попробуйте ещё раз",
    copied: "Скопировано. {paste} — вставить",
    allowPaste: "Разрешите Mifrat в Универсальном доступе, чтобы вставлять. Скопировано",
    allowKeys: "Разрешите Mifrat в Универсальном доступе, чтобы диктовать с {key}",
    allowAccess: "Для диктовки нужно одно разрешение: включите Mifrat в Универсальном доступе (открытая страница), затем удерживайте Fn",
    fnBusy: "macOS тоже использует 🌐 / Fn: в настройках клавиатуры выберите «Нажатие 🌐»: «Ничего не делать»",
    "ctrl+win": "Ctrl+Win",
    "right-alt": "Правый Alt",
    "right-ctrl": "Правый Ctrl",
    fn: "Fn",
    "right-option": "Правый Option",
    "right-command": "Правый Command",
  },
};

/**
 * @param {{
 *   lang: () => string,
 *   command: (command: object) => void,
 *   rebuildMenu: () => void,
 *   button?: (view: null | { phase: string, level: number, handsFree: boolean }) => boolean,
 *   chip?: (chip: { kind: string, text: string, ms?: number }) => boolean,
 * }} deps `button` shows a dictation inside the floating button and `chip`
 *   a notice out of it; each answers false when there is no button.
 */
function createDictation(deps) {
  const settingsFile = path.join(app.getPath("userData"), "dictation.json");
  let settings = { enabled: true, combo: COMBOS[0], clean: true };
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile, "utf8")) };
  } catch {
    /* first run */
  }
  if (!COMBOS.includes(settings.combo)) settings.combo = COMBOS[0];
  const save = () => {
    try {
      fs.writeFileSync(settingsFile, JSON.stringify(settings));
    } catch {
      /* settings are a convenience */
    }
  };

  const s = () => {
    const code = String(deps.lang() || app.getLocale() || "en").slice(0, 2).toLowerCase();
    return STRINGS[code] || STRINGS.en;
  };
  const rtl = () => /^(he|ar)/i.test(String(deps.lang() || app.getLocale() || ""));
  const keyName = () =>
    helperReady ? s()[settings.combo] : mac ? "⌥⇧Space" : "Ctrl+Shift+Space";
  const pasteKey = mac ? "⌘V" : "Ctrl+V";

  /** @type {import("node:child_process").ChildProcess | null} */
  let helper = null;
  let helperReady = false;
  let helperStarts = 0;
  let fallbackOn = false;
  let pasteDenied = false;
  /** macOS still needs Accessibility to hear the key (the helper said so). */
  let listenDenied = false;
  /** macOS does something of its own on 🌐 / Fn (the helper said so). */
  let fnBusy = false;
  /** @type {((ok: boolean) => void) | null} */
  let pasteWaiter = null;

  /** The web page's dictation is up (it said so through the bridge). */
  let pageReady = false;

  /**
   * idle → starting (asked the page) → listening → working (writing it down)
   * → idle. `id` ties the page's answers to this dictation.
   */
  const run = {
    phase: "idle",
    id: "",
    handsFree: false,
    downAt: 0,
    /** The key's press that ends hands-free dictation: its release is ignored. */
    endedByPress: false,
    /** The page said it is listening: the microphone is open. */
    heard: false,
    level: 0,
    timers: /** @type {NodeJS.Timeout[]} */ ([]),
  };
  let lastText = "";

  // ---- The pill --------------------------------------------------------------

  /** @type {BrowserWindow | null} */
  let pill = null;
  let pillHide = null;

  function pillWindow() {
    if (pill && !pill.isDestroyed()) return pill;
    pill = new BrowserWindow({
      width: PILL_W,
      height: PILL_H,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      alwaysOnTop: true,
      backgroundColor: "#00000000",
      // Mac: a panel shows over the app in front without activating Mifrat.
      ...(mac ? { type: "panel" } : {}),
      webPreferences: {
        // A window that never has the focus is throttled on a Mac: its fade-in
        // stopped part way and the pill stayed nearly invisible.
        backgroundThrottling: false,
        preload: path.join(__dirname, "dictationPreload.js"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });
    pill.setAlwaysOnTop(true, "screen-saver");
    pill.setIgnoreMouseEvents(true);
    if (mac) pill.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    pill.webContents.on("will-navigate", (event) => event.preventDefault());
    pill.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    pill.loadFile(path.join(__dirname, "dictation.html"));
    pill.on("closed", () => {
      pill = null;
    });
    return pill;
  }

  /** The dictation whose "to finish" hint was shown already. */

  /** @param {{ phase: string, text?: string, hint?: string }} view */
  function showPill(view, { hideAfter = 0 } = {}) {
    // In the floating button when there is one: the voice and the writing
    // inside it, a notice or a hint as a chip out of it.
    // The pill at the bottom of the screen always shows (the owner saw no
    // sign that dictation had started when it was only the rail's ring); the
    // rail's dictation button moves with it.
    if (view.phase === "notice") deps.button?.(null);
    else deps.button?.({ phase: view.phase, level: run.level, handsFree: run.handsFree });
    const w = pillWindow();
    clearTimeout(pillHide);
    // On the screen with the pointer: where the person is working.
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    w.setBounds({
      x: Math.round(area.x + (area.width - PILL_W) / 2),
      y: Math.round(area.y + area.height - PILL_H - 18),
      width: PILL_W,
      height: PILL_H,
    });
    const send = () =>
      w.webContents.send("dictation:state", {
        level: run.level,
        handsFree: run.handsFree,
        rtl: rtl(),
        ...view,
      });
    if (w.webContents.isLoading()) w.webContents.once("did-finish-load", send);
    else send();
    if (!w.isVisible()) w.showInactive();
    if (hideAfter) pillHide = setTimeout(hidePill, hideAfter);
  }

  function hidePill() {
    deps.button?.(null);
    clearTimeout(pillHide);
    if (!pill || pill.isDestroyed()) return;
    pill.webContents.send("dictation:state", { phase: "idle" });
    pillHide = setTimeout(() => pill?.hide(), 160);
  }

  /** @param {string} text */
  const notice = (text, ms = 2600) => showPill({ phase: "notice", text }, { hideAfter: ms });

  function showRun() {
    if (run.phase === "listening")
      showPill({
        phase: "listening",
        hint: run.handsFree ? s().toFinish.replace("{key}", keyName()) : "",
      });
    else if (run.phase === "working") showPill({ phase: "working" });
  }

  // ---- A dictation -----------------------------------------------------------

  function clearTimers() {
    for (const t of run.timers) clearTimeout(t);
    run.timers = [];
  }

  function reset() {
    clearTimers();
    run.phase = "idle";
    run.id = "";
    run.handsFree = false;
    run.endedByPress = false;
    run.level = 0;
    helperSay("esc off");
  }

  function start({ handsFree = false } = {}) {
    if (!settings.enabled || run.phase !== "idle") return;
    run.phase = "starting";
    run.id = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    run.handsFree = handsFree;
    run.downAt = Date.now();
    run.heard = false;
    run.level = 0;
    helperSay("esc on");
    // The pill shows at once: the microphone is opening.
    showPill({ phase: "listening", hint: handsFree ? s().toFinish.replace("{key}", keyName()) : "" });
    deps.command({ type: "dictation", action: "start", id: run.id, clean: settings.clean });
    const id = run.id;
    run.timers.push(
      setTimeout(() => {
        // Also when the key was let go meanwhile: the page never answered,
        // so nothing is being written down.
        if (run.id !== id || run.heard) return;
        reset();
        notice(pageReady ? s().noMic : s().signIn, 3500);
      }, PAGE_MS),
    );
  }

  function stop() {
    if (run.phase !== "listening" && run.phase !== "starting") return;
    run.phase = "working";
    helperSay("esc on");
    showRun();
    deps.command({ type: "dictation", action: "stop", id: run.id });
    const id = run.id;
    // Most of a long dictation is written down while it is spoken; the rest
    // and the clean-up never take this long: give up.
    run.timers.push(
      setTimeout(() => {
        if (run.id !== id || run.phase !== "working") return;
        reset();
        notice(s().failed);
      }, 3 * 60_000),
    );
  }

  function cancel() {
    if (run.phase === "idle") return;
    deps.command({ type: "dictation", action: "cancel", id: run.id });
    reset();
    hidePill();
  }

  // The key, from the helper or the fallback shortcut.
  function onDown() {
    if (run.phase === "idle") return start();
    if (run.handsFree && (run.phase === "listening" || run.phase === "starting")) {
      run.endedByPress = true;
      stop();
    }
  }

  function onUp() {
    if (run.endedByPress) {
      run.endedByPress = false;
      return;
    }
    if (run.phase !== "listening" && run.phase !== "starting") return;
    if (run.handsFree) return;
    if (Date.now() - run.downAt < TAP_MS) {
      // A tap: hands-free until the next press.
      run.handsFree = true;
      showRun();
      return;
    }
    stop();
  }

  /** Another key while the dictation key was held: it was a shortcut. */
  function onOther() {
    if (!run.handsFree && (run.phase === "starting" || run.phase === "listening")) cancel();
  }

  /** The page's news about the dictation (preload.js dictationState). */
  function fromPage(update) {
    if (!update || String(update.id || "") !== run.id || run.phase === "idle") return;
    const phase = String(update.phase || "");
    if (phase === "listening") {
      run.heard = true;
      if (run.phase === "starting") run.phase = "listening";
      if (run.phase !== "listening") return;
      const level = Math.max(0, Math.min(1, Number(update.level) || 0));
      const changed = Math.abs(level - run.level) > 0.01;
      run.level = level;
      if (changed || !pill?.isVisible()) showRun();
      return;
    }
    if (phase === "working") {
      if (run.phase !== "working") {
        run.phase = "working";
        showRun();
      }
      return;
    }
    if (phase === "done") {
      const text = String(update.text || "").trim();
      reset();
      if (!text) return notice(s().nothing, 1600);
      lastText = text;
      deps.rebuildMenu();
      void paste(text);
      return;
    }
    if (phase === "error") {
      const reason = String(update.reason || "");
      reset();
      notice(reason === "mic" ? s().noMic : s().failed);
    }
  }

  // ---- Paste -----------------------------------------------------------------

  /**
   * The clipboard as it is (every type of every item), to give it back after
   * the paste. Electron 45's clipboard is the W3C one: promises and
   * ClipboardItem.
   */
  async function saveClipboard() {
    const saved = [];
    try {
      for (const item of await clipboard.read()) {
        /** @type {Record<string, Blob | string>} */
        const record = {};
        for (const type of item.types) {
          try {
            record[type] = await item.getType(type);
          } catch {
            /* a type that cannot be read is left out */
          }
        }
        if (Object.keys(record).length) saved.push(record);
      }
    } catch {
      /* nothing to give back */
    }
    return saved;
  }

  /** Puts `text` where the cursor is, then gives the clipboard back. */
  async function paste(text) {
    const before = await saveClipboard();
    await clipboard.writeText(text);
    debug(`paste ${text.length} chars, helper ${helperReady ? "ready" : "off"}`);
    hidePill();
    // Without the helper the text waits on the clipboard. (A paste refused
    // before is tried again: Accessibility may have been allowed since.)
    if (!helperReady) {
      notice(s().copied.replace("{paste}", pasteKey), 3200);
      return;
    }
    const ok = await new Promise((resolve) => {
      pasteWaiter = resolve;
      helperSay("paste");
      setTimeout(() => {
        if (pasteWaiter === resolve) {
          pasteWaiter = null;
          resolve(true);
        }
      }, 800);
    });
    if (!ok) {
      notice(s().allowPaste, 4000);
      return;
    }
    // The app reads the clipboard when the paste arrives: wait, then give
    // it back, unless the person copied something else meanwhile.
    setTimeout(async () => {
      try {
        if ((await clipboard.readText()) !== text) return;
        if (!before.length) clipboard.clear();
        else await clipboard.write(before.map((record) => new ClipboardItem(record)));
      } catch {
        /* the text stays on the clipboard */
      }
    }, 700);
  }

  // ---- The key helper --------------------------------------------------------

  function helperPath() {
    const name = mac ? "keys-mac" : process.platform === "win32" ? "keys-win.exe" : "";
    if (!name) return "";
    const candidates = [
      path.join(process.resourcesPath || "", name),
      path.join(__dirname, "build", name),
    ];
    return candidates.find((p) => {
      try {
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    }) || "";
  }

  function helperSay(line) {
    try {
      if (helper?.stdin?.writable) helper.stdin.write(`${line}\n`);
    } catch {
      /* the helper is gone; it restarts */
    }
  }

  function setFallback(on) {
    if (on === fallbackOn) return;
    fallbackOn = on;
    if (on) {
      try {
        globalShortcut.register(FALLBACK, () => {
          if (run.phase === "idle") start({ handsFree: true });
          else if (run.phase === "starting" || run.phase === "listening") stop();
        });
      } catch {
        fallbackOn = false;
      }
    } else globalShortcut.unregister(FALLBACK);
  }

  function startHelper() {
    if (helper || !settings.enabled) return;
    const file = helperPath();
    if (!file) {
      setFallback(true);
      return;
    }
    helperStarts += 1;
    let child;
    try {
      child = spawn(file, [settings.combo], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    } catch {
      setFallback(true);
      return;
    }
    helper = child;
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      let at;
      while ((at = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, at).trim();
        buffer = buffer.slice(at + 1);
        onHelper(line);
      }
    });
    child.on("error", () => {});
    child.on("exit", () => {
      if (helper !== child) return;
      helper = null;
      helperReady = false;
      setFallback(true);
      deps.rebuildMenu();
      // A crash: try again a few times, then stay on the fallback.
      if (settings.enabled && helperStarts < 4) setTimeout(startHelper, 2000 * helperStarts);
    });
  }

  let keysAsked = false;
  function onHelper(line) {
    debug(`helper ${line}`);
    if (line === "ready") {
      helperReady = true;
      listenDenied = false;
      fnBusy = false;
      setFallback(false);
      deps.rebuildMenu();
      return;
    }
    if (line === "down") return onDown();
    if (line === "up") return onUp();
    if (line === "other") return onOther();
    if (line === "esc") return cancel();
    if (line === "pasted") {
      if (pasteDenied) setTimeout(deps.rebuildMenu, 0);
      pasteDenied = false;
      pasteWaiter?.(true);
      pasteWaiter = null;
      return;
    }
    if (line === "error paste" || line === "need paste") {
      repairPermission();
      if (!pasteDenied) setTimeout(deps.rebuildMenu, 0);
      pasteDenied = true;
      // Said at start (no Accessibility yet): nobody waits for a paste.
      if (line === "need paste") return;
      pasteWaiter?.(false);
      pasteWaiter = null;
      return;
    }
    if (line === "fn busy") {
      // Said when the key is Fn and macOS switches the language, opens emoji
      // or its own dictation on it: shown once, and on the rail's card.
      if (!fnBusy) {
        fnBusy = true;
        deps.rebuildMenu();
        notice(s().fnBusy, 8000);
      }
      return;
    }
    if (line === "error listen") {
      // macOS asks for Accessibility; until then the fallback shortcut.
      setFallback(true);
      repairPermission();
      if (!listenDenied) {
        listenDenied = true;
        deps.rebuildMenu();
      }
      if (!keysAsked) {
        keysAsked = true;
        notice(s().allowKeys.replace("{key}", s()[settings.combo]), 6000);
      }
    }
  }

  /**
   * macOS keeps a permission for the exact build it was given to. This app
   * is not signed with an Apple developer certificate, so every update
   * quietly voids it while System Settings still shows Mifrat switched on,
   * and turning it on again does nothing. Once per version, when the helper
   * finds it missing: remove Mifrat's stale Accessibility and Input
   * Monitoring entries (only Mifrat's own), start the helper again so macOS
   * asks afresh, and open the Accessibility page.
   */
  let repairing = false;
  function repairPermission() {
    if (!mac || repairing) return;
    const version = app.getVersion();
    if (settings.permissionResetFor === version) return;
    repairing = true;
    settings.permissionResetFor = version;
    save();
    debug(`permission reset for ${version}`);
    const id = "com.mifrat.desktop";
    execFile("/usr/bin/tccutil", ["reset", "Accessibility", id], () =>
      execFile("/usr/bin/tccutil", ["reset", "ListenEvent", id], () => {
        stopHelper();
        helperStarts = 0;
        setTimeout(() => {
          repairing = false;
          startHelper();
          void shell.openExternal(
            "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
          );
          notice(s().allowAccess, 12_000);
        }, 600);
      }),
    );
  }

  function stopHelper() {
    const child = helper;
    helper = null;
    helperReady = false;
    if (!child) return;
    helperSay("quit");
    try {
      child.stdin?.end();
    } catch {
      /* already closed */
    }
    setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* already gone */
      }
    }, 500).unref();
  }

  function setEnabled(on) {
    settings.enabled = !!on;
    save();
    if (settings.enabled) {
      helperStarts = 0;
      startHelper();
    } else {
      cancel();
      stopHelper();
      setFallback(false);
    }
    deps.rebuildMenu();
  }

  function setCombo(next) {
    if (!COMBOS.includes(next)) return;
    settings.combo = next;
    // The helper says "fn busy" again if it still applies.
    fnBusy = false;
    save();
    helperSay(`combo ${next}`);
    deps.rebuildMenu();
  }

  return {
    /**
     * For the floating button's Dictation card: on or off, the key, and what
     * macOS still needs ("listen" and "paste": Accessibility; "fn": its own
     * use of 🌐 / Fn turned off in Keyboard settings).
     */
    status() {
      return {
        enabled: !!settings.enabled,
        key: keyName(),
        ready: helperReady,
        needs: !mac
          ? ""
          : listenDenied
            ? "listen"
            : pasteDenied
              ? "paste"
              : fnBusy && settings.combo === "fn"
                ? "fn"
                : "",
      };
    },
    setEnabled,
    /** macOS: the Privacy pane the dictation still needs. */
    openPermission() {
      if (!mac) return;
      if (!listenDenied && !pasteDenied && fnBusy) {
        void shell.openExternal("x-apple.systempreferences:com.apple.Keyboard-Settings.extension");
        return;
      }
      void shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      );
    },
    start() {
      if (settings.enabled) startHelper();
    },
    /** The page's dictation control is up, or gone (a reload, a new window). */
    setPageReady(ready) {
      pageReady = !!ready;
      if (!pageReady && run.phase !== "idle") {
        reset();
        hidePill();
      }
    },
    fromPage,
    /** True while dictating: no update restart now. */
    busy: () => run.phase !== "idle",
    /** The tray menu's Dictation submenu. */
    menuItems() {
      const t = s();
      return [
        {
          label: t.menu,
          submenu: Menu.buildFromTemplate([
            {
              label: t.enabled.replace("{key}", keyName()),
              type: "checkbox",
              checked: settings.enabled,
              click: (item) => setEnabled(item.checked),
            },
            {
              label: t.key,
              enabled: settings.enabled,
              submenu: COMBOS.map((combo) => ({
                label: t[combo],
                type: "radio",
                checked: settings.combo === combo,
                click: () => setCombo(combo),
              })),
            },
            {
              label: t.clean,
              type: "checkbox",
              checked: settings.clean,
              click: (item) => {
                settings.clean = item.checked;
                save();
              },
            },
            { type: "separator" },
            {
              label: t.pasteLast,
              enabled: !!lastText,
              click: () => setTimeout(() => void paste(lastText), 250),
            },
          ]),
        },
      ];
    },
    shutdown() {
      cancel();
      stopHelper();
      setFallback(false);
      pill?.destroy();
    },
  };
}

module.exports = { createDictation };
