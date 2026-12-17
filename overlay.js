// Mifrat at hand without opening the window (like Wispr Flow / Granola):
//   - the floating button: a small Mifrat circle, above every app, wherever
//     the person drags it. Hover it for Transcribe / Ask Julius / Open Mifrat
//     (and Note this, in a meeting). Everything else comes out of it as a
//     short chip that leaves by itself: a task or a note Julius heard in the
//     meeting, an offer to transcribe a call, Julius's answer, dictation's
//     notices. Dictation shows inside the button (the voice, then writing).
//   - the tray icon (menu bar on a Mac, by the clock on Windows): hovering
//     it opens the same quick panel; right-click for the menu.
//   - the quick chat: a small Julius window with a project picker
//     (mifrat.com/QuickChat).
// The windows are local pages (bubble.html) with their own tiny bridge
// (bubblePreload.js); they only send button presses to main.js.

const {
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  app,
  ipcMain,
  nativeImage,
  screen,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");

/**
 * The quick chat's material: Windows 11 22H2+ (build 22621) has acrylic,
 * macOS has vibrancy; anything older gets "solid" (the page paints it).
 */
function chatMaterial() {
  if (process.platform === "darwin") return "vibrancy";
  if (process.platform !== "win32") return "solid";
  const build = Number(String(require("node:os").release()).split(".")[2]) || 0;
  return build >= 22621 ? "acrylic" : "solid";
}

/**
 * MIFRAT_OVERLAY_LOG=<file>: the floating button's presses and every window's
 * state (shown, in front, where), for support and scripts/bubble-check.mjs.
 */
const debug = process.env.MIFRAT_OVERLAY_LOG
  ? (line) => {
      try {
        fs.appendFileSync(process.env.MIFRAT_OVERLAY_LOG, `${Date.now()} ${line}
`);
      } catch {
        /* a log is a convenience */
      }
    }
  : null;

const BUBBLE_W = 460;
// Tall enough for a few chips and the menu beside the button, so the button
// itself never moves when they come and go.
const BUBBLE_H = 400;
/** The round button: its size, and its gap from its side of the window. */
const CIRCLE = 38;
const CIRCLE_GAP = 6;
const PANEL_W = 300;
const PANEL_H = 214;
const EDGE = 8;

const STRINGS = {
  en: {
    transcribe: "Transcribe",
    stop: "Stop",
    askJulius: "Ask Julius",
    openMifrat: "Open Mifrat",
    restartToUpdate: "Restart to update ({version})",
    listening: "Listening…",
    paused: "Paused",
    usingMic: "{app} is using the microphone",
    browserUsingMic: "Your browser is using the microphone",
    transcribeCall: "Transcribe this call?",
    notNow: "Not now",
    start: "Transcribe",
    callEnded: "The call ended",
    stopTranscribing: "Stop transcribing and sum it up?",
    keepGoing: "Keep going",
    openChat: "Open in chat",
    juliusAnswer: "Julius",
    hideBubble: "Hide the floating button",
    showBubble: "Show the floating button",
    detectCalls: "Offer to transcribe calls",
    quit: "Quit Mifrat",
    stillRunning: "Mifrat is still running",
    stillRunningBody:
      "Open it from the floating button or the Mifrat icon by the clock.",
    noteThis: "Note this",
    noted: "Noted",
    onButton: "On the floating button",
    showMarks: "Tasks and notes from the meeting",
    showWords: "Live words",
    showAnswers: "Julius's answers",
    tooltip: "Mifrat: hover for Transcribe and Ask Julius",
  },
  he: {
    transcribe: "תמלול",
    stop: "סיום",
    askJulius: "לשאול את Julius",
    openMifrat: "לפתוח את Mifrat",
    restartToUpdate: "להפעיל מחדש לעדכון ({version})",
    listening: "מקשיב…",
    paused: "מושהה",
    usingMic: "{app} משתמש במיקרופון",
    browserUsingMic: "הדפדפן משתמש במיקרופון",
    transcribeCall: "לתמלל את השיחה?",
    notNow: "לא עכשיו",
    start: "לתמלל",
    callEnded: "השיחה הסתיימה",
    stopTranscribing: "לסיים את התמלול ולסכם?",
    keepGoing: "להמשיך",
    openChat: "לפתוח בצ׳אט",
    juliusAnswer: "Julius",
    hideBubble: "להסתיר את הכפתור הצף",
    showBubble: "להציג את הכפתור הצף",
    detectCalls: "להציע לתמלל שיחות",
    quit: "יציאה מ-Mifrat",
    stillRunning: "Mifrat עדיין פועלת",
    stillRunningBody: "אפשר לפתוח אותה מהכפתור הצף או מסמל Mifrat ליד השעון.",
    noteThis: "לסמן את זה",
    noted: "סומן",
    onButton: "על הכפתור הצף",
    showMarks: "משימות והערות מהפגישה",
    showWords: "המילים בזמן אמת",
    showAnswers: "התשובות של Julius",
    tooltip: "Mifrat: העבירו את העכבר לתמלול ולשאלה ל-Julius",
  },
  ru: {
    transcribe: "Расшифровать",
    stop: "Стоп",
    askJulius: "Спросить Julius",
    openMifrat: "Открыть Mifrat",
    restartToUpdate: "Перезапустить для обновления ({version})",
    listening: "Слушаю…",
    paused: "Пауза",
    usingMic: "{app} использует микрофон",
    browserUsingMic: "Браузер использует микрофон",
    transcribeCall: "Расшифровать звонок?",
    notNow: "Не сейчас",
    start: "Расшифровать",
    callEnded: "Звонок закончился",
    stopTranscribing: "Остановить расшифровку и подвести итоги?",
    keepGoing: "Продолжить",
    openChat: "Открыть в чате",
    juliusAnswer: "Julius",
    hideBubble: "Скрыть плавающую кнопку",
    showBubble: "Показать плавающую кнопку",
    detectCalls: "Предлагать расшифровку звонков",
    quit: "Выйти из Mifrat",
    stillRunning: "Mifrat продолжает работать",
    stillRunningBody: "Откройте его с плавающей кнопки или значка Mifrat у часов.",
    noteThis: "Отметить это",
    noted: "Отмечено",
    onButton: "На плавающей кнопке",
    showMarks: "Задачи и заметки со встречи",
    showWords: "Слова в реальном времени",
    showAnswers: "Ответы Julius",
    tooltip: "Mifrat: наведите для расшифровки и Julius",
  },
  ar: {
    transcribe: "تفريغ",
    stop: "إيقاف",
    askJulius: "اسأل Julius",
    openMifrat: "فتح Mifrat",
    restartToUpdate: "إعادة التشغيل للتحديث ({version})",
    listening: "أستمع…",
    paused: "متوقف مؤقتًا",
    usingMic: "{app} يستخدم الميكروفون",
    browserUsingMic: "المتصفح يستخدم الميكروفون",
    transcribeCall: "تفريغ هذه المكالمة؟",
    notNow: "ليس الآن",
    start: "تفريغ",
    callEnded: "انتهت المكالمة",
    stopTranscribing: "إيقاف التفريغ وتلخيصه؟",
    keepGoing: "متابعة",
    openChat: "فتح في المحادثة",
    juliusAnswer: "Julius",
    hideBubble: "إخفاء الزر العائم",
    showBubble: "إظهار الزر العائم",
    detectCalls: "اقتراح تفريغ المكالمات",
    quit: "إنهاء Mifrat",
    stillRunning: "Mifrat ما زال يعمل",
    stillRunningBody: "افتحه من الزر العائم أو من أيقونة Mifrat بجانب الساعة.",
    noteThis: "دوّن هذا",
    noted: "تم التدوين",
    onButton: "على الزر العائم",
    showMarks: "المهام والملاحظات من الاجتماع",
    showWords: "الكلمات مباشرة",
    showAnswers: "إجابات Julius",
    tooltip: "Mifrat: مرّر المؤشر للتفريغ وسؤال Julius",
  },
  hi: {
    transcribe: "ट्रांसक्राइब",
    stop: "बंद करें",
    askJulius: "Julius से पूछें",
    openMifrat: "Mifrat खोलें",
    restartToUpdate: "अपडेट के लिए फिर से शुरू करें ({version})",
    listening: "सुन रहा है…",
    paused: "रुका हुआ",
    usingMic: "{app} माइक्रोफ़ोन इस्तेमाल कर रहा है",
    browserUsingMic: "ब्राउज़र माइक्रोफ़ोन इस्तेमाल कर रहा है",
    transcribeCall: "यह कॉल ट्रांसक्राइब करें?",
    notNow: "अभी नहीं",
    start: "ट्रांसक्राइब करें",
    callEnded: "कॉल ख़त्म हो गई",
    stopTranscribing: "ट्रांसक्रिप्शन रोककर सार बनाएँ?",
    keepGoing: "जारी रखें",
    openChat: "चैट में खोलें",
    juliusAnswer: "Julius",
    hideBubble: "फ़्लोटिंग बटन छिपाएँ",
    showBubble: "फ़्लोटिंग बटन दिखाएँ",
    detectCalls: "कॉल ट्रांसक्राइब करने का सुझाव दें",
    quit: "Mifrat बंद करें",
    stillRunning: "Mifrat अभी भी चल रहा है",
    stillRunningBody: "इसे फ़्लोटिंग बटन या घड़ी के पास Mifrat आइकन से खोलें।",
    noteThis: "इसे नोट करें",
    noted: "नोट किया गया",
    onButton: "फ़्लोटिंग बटन पर",
    showMarks: "मीटिंग के काम और नोट",
    showWords: "लाइव शब्द",
    showAnswers: "Julius के जवाब",
    tooltip: "Mifrat: ट्रांसक्राइब और Julius के लिए माउस ले जाएँ",
  },
};

/**
 * @param {{
 *   origin: string,
 *   preload: string,
 *   isMifrat: (url: string) => boolean,
 *   guardContents: (contents: Electron.WebContents) => void,
 *   showMain: () => void,
 *   mainWindow?: () => Electron.BrowserWindow | null,
 *   command: (command: string, options?: { show?: boolean }) => void,
 *   openPath: (path: string) => void,
 *   restartToUpdate?: () => void,
 *   extraMenu?: () => Electron.MenuItemConstructorOptions[],
 * }} deps
 */
function createOverlay(deps) {
  const settingsFile = path.join(app.getPath("userData"), "overlay.json");
  let settings = {
    bubble: true,
    detectCalls: true,
    side: "right",
    y: -1,
    /** The button's middle on the screen, once it was dragged somewhere. */
    x: -1,
    cy: -1,
    /** What comes out of the button by itself (the tray menu). */
    show: { marks: true, words: false, answers: true },
    closeHintShown: false,
  };
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile, "utf8")) };
  } catch {
    /* first run */
  }
  settings.show = { marks: true, words: false, answers: true, ...(settings.show || {}) };
  const save = () => {
    try {
      fs.writeFileSync(settingsFile, JSON.stringify(settings));
    } catch {
      /* settings are a convenience */
    }
  };

  const lang = () => {
    const code = (state.lang || app.getLocale() || "en").slice(0, 2).toLowerCase();
    return STRINGS[code] ? code : "en";
  };
  const s = () => STRINGS[lang()];

  /** What the windows show. */
  const state = {
    lang: "",
    meeting: { phase: "idle", seconds: 0, line: "", hasSystemAudio: false, canNote: false },
    /** @type {null | { kind: string, title: string, detail: string, path?: string }} */
    suggestion: null,
    /** A downloaded update waiting for a restart (updates.js). */
    update: "",
    /** Dictation in the button: { phase: "listening" | "working", level, handsFree }. */
    dictation: null,
  };
  let suggestionTimer = null;

  /** @type {BrowserWindow | null} */
  let bubble = null;
  /** @type {BrowserWindow | null} */
  let panel = null;
  /** @type {BrowserWindow | null} */
  let chat = null;
  /** @type {Tray | null} */
  let tray = null;
  let panelWatch = null;
  let drag = null;
  /** The side the button had in its window when the drag began. */
  let dragSide = "right";
  /** Where the pointer held the window when the button was pressed. */
  let grip = null;
  let dragEndedAt = 0;
  /** Mifrat's own window is in front: the floating button steps aside. */
  let mainActive = false;
  /** The floating button's visible parts (window coordinates), from the page. */
  let hotRects = [];
  let pointerOver = false;
  /** The part of the button the pointer is on (an index of hotRects), -1 for none. */
  let pointerPart = -1;
  /** When the pointer was last on the button (or dragging it). */
  let engagedAt = 0;
  /** Mifrat's window is kept from taking the focus while the pointer is on the button (Mac). */
  let mainHeld = false;
  let mainHeldTimer = null;

  /** The pointer is on the button now, or was a moment ago. */
  const engaged = () => pointerOver || !!drag || Date.now() - engagedAt < 1500;

  /**
   * Mac: a press on the button made Mifrat the active app, and its main
   * window, open on another screen, took the focus: it "jumped up", and the
   * button (which steps aside when Mifrat is in front) hid under the press,
   * so a drag never began. While the pointer is on the button the main window
   * cannot take the focus; it can again a moment after the pointer leaves, and
   * at once when Mifrat is opened on purpose (releaseMain).
   * @param {boolean} hold
   */
  function holdMain(hold) {
    if (process.platform !== "darwin") return;
    clearTimeout(mainHeldTimer);
    const main = deps.mainWindow?.();
    if (!main || main.isDestroyed()) {
      mainHeld = false;
      return;
    }
    if (hold) {
      // In front already (the button shows a dictation over it): left alone.
      // By what its focus and blur events said: on a Mac the window can still
      // answer "focused" while another app is the active one.
      if (mainHeld || mainActive) return;
      main.setFocusable(false);
      mainHeld = true;
      return;
    }
    if (!mainHeld) return;
    mainHeldTimer = setTimeout(releaseMain, 150);
  }

  /** Mifrat's window can take the focus again. */
  function releaseMain() {
    clearTimeout(mainHeldTimer);
    if (!mainHeld) return;
    mainHeld = false;
    const main = deps.mainWindow?.();
    if (main && !main.isDestroyed()) main.setFocusable(true);
  }
  let pointerWatch = null;

  const icon = path.join(__dirname, "build", "icon.png");

  function payload(mode) {
    return {
      mode,
      side: bubbleSide(),
      dir: ["he", "ar"].includes(lang()) ? "rtl" : "ltr",
      strings: s(),
      meeting: state.meeting,
      suggestion: mode === "bubble" ? state.suggestion : null,
      dictation: mode === "bubble" ? state.dictation : null,
      // Near the top of its screen the chips open below the button.
      below: circleCentre().y - circleCentre().area.y < 150,
      show: settings.show,
    };
  }

  function push() {
    if (bubble && !bubble.isDestroyed())
      bubble.webContents.send("bubble:state", payload("bubble"));
    if (panel && !panel.isDestroyed())
      panel.webContents.send("bubble:state", payload("panel"));
    if (tray) tray.setToolTip(s().tooltip);
  }

  function overlayWindow(options) {
    const w = new BrowserWindow({
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      show: false,
      hasShadow: false,
      alwaysOnTop: true,
      webPreferences: {
        preload: path.join(__dirname, "bubblePreload.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
      ...options,
    });
    // Above full-screen apps and on every Space (a call in full screen).
    w.setAlwaysOnTop(true, "floating");
    if (process.platform === "darwin")
      w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    w.webContents.on("will-navigate", (event) => event.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    return w;
  }

  // ---- The floating button ------------------------------------------------

  /**
   * The button's middle on the screen: where it was dragged to, kept inside
   * the screen it is on (a screen that is gone gives the nearest one), or by
   * the right edge of the main screen before the first drag.
   */
  function circleCentre() {
    const half = CIRCLE / 2;
    const placed = settings.x >= 0 || settings.cy >= 0;
    const area = (
      placed
        ? screen.getDisplayNearestPoint({ x: settings.x, y: settings.cy })
        : screen.getPrimaryDisplay()
    ).workArea;
    const edge = EDGE + CIRCLE_GAP + half;
    // Before 1.14 only the side and the window's top were kept.
    const x = placed
      ? settings.x
      : settings.side === "left"
        ? area.x + edge
        : area.x + area.width - edge;
    const y = placed
      ? settings.cy
      : settings.y >= 0
        ? settings.y + 150
        : Math.round(area.y + area.height * 0.62);
    return {
      x: Math.min(Math.max(x, area.x + edge), area.x + area.width - edge),
      y: Math.min(Math.max(y, area.y + edge), area.y + area.height - edge),
      area,
    };
  }

  /** The side of its screen the button is on: its chips and menu open towards the middle. */
  function bubbleSide() {
    const c = circleCentre();
    return c.x < c.area.x + c.area.width / 2 ? "left" : "right";
  }

  /** The window around the button: the button in the middle of its outer side. */
  function bubbleBounds() {
    const c = circleCentre();
    const out = CIRCLE / 2 + CIRCLE_GAP;
    return {
      x: Math.round(bubbleSide() === "left" ? c.x - out : c.x + out - BUBBLE_W),
      y: Math.round(c.y - BUBBLE_H / 2),
      width: BUBBLE_W,
      height: BUBBLE_H,
    };
  }

  /** Mifrat's own window in front hides the button, except while it shows a dictation. */
  const steppedAside = () => mainActive && !state.dictation;

  function showBubble() {
    if (steppedAside()) return;
    if (bubble && !bubble.isDestroyed()) {
      if (!bubble.isVisible()) {
        // Hidden with the pointer on it, it would come back taking every
        // click in its window: it starts again letting them through.
        pointerOver = false;
        pointerPart = -1;
        bubble.setIgnoreMouseEvents(true, { forward: true });
        bubble.webContents.send("bubble:pointer", false);
        bubble.showInactive();
      }
      watchPointer();
      return;
    }
    bubble = overlayWindow({
      ...bubbleBounds(),
      transparent: true,
      backgroundColor: "#00000000",
      // Clicking it never takes the focus from the call.
      focusable: false,
      ...(process.platform === "darwin" ? { type: "panel" } : {}),
    });
    // Clicks go through the empty part of the window to what is below.
    bubble.setIgnoreMouseEvents(true, { forward: true });
    bubble.loadFile(path.join(__dirname, "bubble.html"), {
      query: { mode: "bubble" },
    });
    bubble.webContents.on("did-finish-load", push);
    bubble.once("ready-to-show", () => {
      if (!steppedAside()) bubble?.showInactive();
    });
    bubble.on("closed", () => {
      bubble = null;
      stopPointerWatch();
    });
    watchPointer();
  }

  function hideBubble() {
    stopPointerWatch();
    bubble?.destroy();
    bubble = null;
  }

  /**
   * Where the pointer is, from here rather than the page's mouseenter and
   * mouseleave: switching the window between "takes the pointer" and "lets it
   * through" fires those events again, and the button flickered open and shut.
   * The window takes the pointer only over the parts the page reports.
   */
  function watchPointer() {
    if (pointerWatch) return;
    pointerWatch = setInterval(() => {
      if (!bubble || bubble.isDestroyed() || !bubble.isVisible()) return;
      const point = screen.getCursorScreenPoint();
      const b = bubble.getBounds();
      const x = point.x - b.x;
      const y = point.y - b.y;
      // Which part it is on (the page tells the button from an offer's chip).
      const part = drag
        ? -2
        : hotRects.findIndex(
            (r) =>
              x >= r.x - 2 && x <= r.x + r.width + 2 && y >= r.y - 2 && y <= r.y + r.height + 2,
          );
      if (part === pointerPart) return;
      pointerPart = part;
      const over = part !== -1;
      if (over) engagedAt = Date.now();
      if (over !== pointerOver) {
        pointerOver = over;
        holdMain(over);
        bubble.setIgnoreMouseEvents(!over, { forward: true });
        // Mifrat came to the front while the pointer was on the button: the
        // button steps aside now that the pointer has left.
        if (!over && steppedAside()) {
          bubble.webContents.send("bubble:pointer", false, { x, y });
          stopPointerWatch();
          bubble.hide();
          return;
        }
      }
      bubble.webContents.send("bubble:pointer", over, { x, y });
    }, 40);
  }

  function stopPointerWatch() {
    clearInterval(pointerWatch);
    pointerWatch = null;
    pointerOver = false;
    pointerPart = -1;
    releaseMain();
  }

  function setBubbleEnabled(on) {
    settings.bubble = !!on;
    save();
    if (on) showBubble();
    else hideBubble();
    rebuildTrayMenu();
  }

  // ---- The tray icon and its quick panel ----------------------------------

  function trayImage() {
    const image = nativeImage.createFromPath(icon);
    const size = process.platform === "darwin" ? 18 : 16;
    return image.isEmpty() ? image : image.resize({ width: size, height: size });
  }

  function rebuildTrayMenu() {
    if (!tray) return;
    const live = ["recording", "paused"].includes(state.meeting.phase);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: s().openMifrat, click: deps.showMain },
        {
          label: live ? s().stop : s().transcribe,
          click: () => deps.command(live ? "meeting-stop" : "meeting-start", { show: false }),
        },
        { label: s().askJulius, click: () => openChat() },
        { type: "separator" },
        // Dictation anywhere (dictation.js).
        ...(deps.extraMenu ? deps.extraMenu() : []),
        {
          label: s().showBubble,
          type: "checkbox",
          checked: settings.bubble,
          click: (item) => setBubbleEnabled(item.checked),
        },
        {
          label: s().onButton,
          enabled: settings.bubble,
          submenu: ["marks", "words", "answers"].map((key) => ({
            label: s()[{ marks: "showMarks", words: "showWords", answers: "showAnswers" }[key]],
            type: "checkbox",
            checked: !!settings.show[key],
            click: (item) => {
              settings.show = { ...settings.show, [key]: item.checked };
              save();
              push();
            },
          })),
        },
        {
          label: s().detectCalls,
          type: "checkbox",
          checked: settings.detectCalls,
          click: (item) => {
            settings.detectCalls = item.checked;
            save();
          },
        },
        { type: "separator" },
        ...(state.update && deps.restartToUpdate
          ? [
              {
                label: s().restartToUpdate.replace("{version}", state.update),
                click: () => deps.restartToUpdate(),
              },
            ]
          : []),
        { label: s().quit, click: () => app.quit() },
      ]),
    );
  }

  function panelBounds() {
    const b = tray?.getBounds() || { x: 0, y: 0, width: 0, height: 0 };
    const display = screen.getDisplayNearestPoint({ x: b.x, y: b.y });
    const area = display.workArea;
    const x = Math.min(
      Math.max(Math.round(b.x + b.width / 2 - PANEL_W / 2), area.x + 4),
      area.x + area.width - PANEL_W - 4,
    );
    // Below a menu bar at the top (Mac), above a taskbar at the bottom.
    const top = b.y < area.y + area.height / 2;
    const y = top ? area.y + 4 : area.y + area.height - PANEL_H - 4;
    return { x, y, width: PANEL_W, height: PANEL_H };
  }

  const inside = (point, r, pad = 0) =>
    point.x >= r.x - pad &&
    point.x <= r.x + r.width + pad &&
    point.y >= r.y - pad &&
    point.y <= r.y + r.height + pad;

  function openPanel() {
    if (!panel || panel.isDestroyed()) {
      panel = overlayWindow({
        ...panelBounds(),
        transparent: true,
        backgroundColor: "#00000000",
        ...(process.platform === "darwin" ? { type: "panel" } : {}),
      });
      panel.loadFile(path.join(__dirname, "bubble.html"), {
        query: { mode: "panel" },
      });
      panel.webContents.on("did-finish-load", push);
      panel.on("blur", () => closePanelSoon(300));
      panel.on("closed", () => {
        panel = null;
      });
    } else panel.setBounds(panelBounds());
    panel.showInactive();
    // Closes once the pointer has left both the icon and the panel a moment.
    clearInterval(panelWatch);
    let away = 0;
    panelWatch = setInterval(() => {
      if (!panel || panel.isDestroyed()) return clearInterval(panelWatch);
      const point = screen.getCursorScreenPoint();
      const over =
        inside(point, panel.getBounds(), 6) ||
        (tray && inside(point, tray.getBounds(), 6));
      away = over ? 0 : away + 1;
      if (away >= 3) closePanel();
    }, 250);
  }

  function closePanel() {
    clearInterval(panelWatch);
    if (panel && !panel.isDestroyed()) panel.hide();
  }

  function closePanelSoon(ms) {
    setTimeout(() => {
      if (!panel || panel.isDestroyed()) return;
      const point = screen.getCursorScreenPoint();
      if (!inside(point, panel.getBounds(), 6)) closePanel();
    }, ms);
  }

  function setupTray() {
    tray = new Tray(trayImage());
    tray.setToolTip(s().tooltip);
    // Hover opens the quick panel (Windows and Mac).
    tray.on("mouse-enter", openPanel);
    tray.on("mouse-move", () => {
      if (!panel || panel.isDestroyed() || !panel.isVisible()) openPanel();
    });
    tray.on("click", () =>
      panel && !panel.isDestroyed() && panel.isVisible() ? closePanel() : openPanel(),
    );
    if (process.platform === "win32") tray.on("double-click", deps.showMain);
    rebuildTrayMenu();
  }

  // ---- Quick chat ---------------------------------------------------------

  /** The quick chat's address; `path` may carry a project and a question. */
  function chatUrl(material, path) {
    const params = new URLSearchParams({ material });
    try {
      const asked = new URL(String(path || ""), deps.origin).searchParams;
      for (const key of ["id", "new", "ask"])
        if (asked.get(key)) params.set(key, String(asked.get(key)).slice(0, 500));
    } catch {
      /* no path: the chat as it was */
    }
    return `${deps.origin}/QuickChat?${params}`;
  }

  /** @param {string} [path] a chat to open on (Julius's answer card) */
  function openChat(path) {
    closePanel();
    if (chat && !chat.isDestroyed()) {
      if (path) chat.loadURL(chatUrl(chatMaterial(), path));
      chat.show();
      chat.focus();
      return;
    }
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const width = 440;
    const height = Math.min(700, area.height - 40);
    const material = chatMaterial();
    chat = new BrowserWindow({
      // Frameless glass: the page draws its own header (project picker and
      // a close button). Real blur where the system has it; elsewhere the
      // page paints Mifrat's solid glass.
      frame: false,
      ...(material === "acrylic"
        ? { backgroundMaterial: "acrylic", backgroundColor: "#00000000" }
        : material === "vibrancy"
          ? {
              vibrancy: "under-window",
              visualEffectState: "active",
              backgroundColor: "#00000000",
            }
          : { backgroundColor: "#f3f1f9" }),
      width,
      height,
      x:
        bubbleSide() === "left"
          ? area.x + BUBBLE_W / 3
          : area.x + area.width - width - 72,
      y: area.y + Math.round((area.height - height) / 2),
      minWidth: 360,
      minHeight: 420,
      title: "Julius",
      icon,
      alwaysOnTop: true,
      autoHideMenuBar: true,
      show: false,
      // Mac: a panel takes the keyboard without activating Mifrat. Activating
      // the app brought Mifrat's main window to the front with the chat, so
      // every click on the floating button looked like it opened Mifrat.
      ...(process.platform === "darwin" ? { type: "panel" } : {}),
      webPreferences: {
        preload: deps.preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: true,
      },
    });
    deps.guardContents(chat.webContents);
    // The app is not active while the panel has the keyboard, so the menu's
    // Cmd+C / Cmd+V may not reach it: the chat handles them itself.
    if (process.platform === "darwin")
      chat.webContents.on("before-input-event", (event, input) => {
        if (input.type !== "keyDown" || !input.meta || input.alt || input.control)
          return;
        const contents = chat?.webContents;
        if (!contents) return;
        const key = String(input.key || "").toLowerCase();
        const action = {
          c: () => contents.copy(),
          v: () => contents.paste(),
          x: () => contents.cut(),
          a: () => contents.selectAll(),
          z: () => (input.shift ? contents.redo() : contents.undo()),
        }[key];
        if (!action) return;
        event.preventDefault();
        action();
      });
    chat.once("ready-to-show", () => chat?.show());
    chat.on("closed", () => {
      chat = null;
    });
    chat.loadURL(chatUrl(material, path));
  }

  /** The quick chat page's close button hides the window (it keeps its chat). */
  function hideChat() {
    if (chat && !chat.isDestroyed()) chat.hide();
  }

  // ---- Suggestions (a call started, a meeting is due, the call ended) -----

  function clearSuggestion() {
    clearTimeout(suggestionTimer);
    state.suggestion = null;
    push();
  }

  /**
   * @param {{ kind: string, title: string, detail?: string, path?: string }} offer
   */
  function suggest(offer) {
    if (offer.kind === "answer" && !settings.show.answers) return;
    clearTimeout(suggestionTimer);
    state.suggestion = {
      kind: offer.kind,
      title: String(offer.title || "").slice(0, 120),
      detail: String(offer.detail || "").slice(0, 200),
      path: offer.path,
    };
    if (settings.bubble) {
      showBubble();
      push();
    } else if (Notification.isSupported()) {
      // No floating button: a system notification makes the same offer.
      const note = new Notification({
        title: state.suggestion.title,
        body: state.suggestion.detail,
      });
      note.on("click", () => acceptSuggestion());
      note.show();
    }
    // An answer card fades after 20 s if untouched: a late answer is noise.
    suggestionTimer = setTimeout(
      clearSuggestion,
      offer.kind === "calendar"
        ? 120_000
        : offer.kind === "answer"
          ? 20_000
          : 45_000,
    );
  }

  function acceptSuggestion() {
    const offer = state.suggestion;
    clearSuggestion();
    if (!offer) return;
    releaseMain();
    if (offer.kind === "call-ended") deps.command("meeting-stop", { show: true });
    // Julius's answer: the quick chat opens on it, the question asked.
    else if (offer.kind === "answer") openChat(offer.path);
    else if (offer.path) {
      deps.showMain();
      deps.openPath(offer.path);
    } else deps.command("meeting-start", { show: false });
  }

  // ---- Messages from the overlay pages -------------------------------------

  const fromOverlay = (event) =>
    [bubble, panel].some(
      (w) => w && !w.isDestroyed() && event.sender === w.webContents,
    );

  ipcMain.on("bubble:action", (event, action) => {
    if (!fromOverlay(event)) return;
    debug?.(`action ${action}`);
    // The release of a drag is not a click on the button.
    if (
      (action === "open" || action === "toggle-chat") &&
      (drag || Date.now() - dragEndedAt < 400)
    )
      return;
    const live = ["recording", "paused"].includes(state.meeting.phase);
    switch (action) {
      case "toggle-meeting":
        deps.command(live ? "meeting-stop" : "meeting-start", { show: false });
        break;
      case "open":
        closePanel();
        releaseMain();
        deps.showMain();
        break;
      case "transcript":
        releaseMain();
        // The tray panel's line: Mifrat's Meetings page, asked for there.
        // (The floating button's line opens its own longer view instead.)
        closePanel();
        deps.showMain();
        deps.openPath("/Meetings");
        break;
      case "chat":
        openChat();
        break;
      case "toggle-chat":
        // The button itself: opens the quick chat, a second click hides it.
        if (chat && !chat.isDestroyed() && chat.isVisible() && chat.isFocused())
          chat.hide();
        else openChat();
        break;
      case "accept":
        acceptSuggestion();
        break;
      case "note":
        // The page keeps the moment with the words just said, and answers
        // with a chip ("Noted").
        if (live && state.meeting.canNote) deps.command("meeting-note", { show: false });
        break;
      case "dismiss":
        // "Not now" on Julius's answer: no more cards in this meeting.
        if (state.suggestion?.kind === "answer")
          deps.command("assist-mute", { show: false });
        clearSuggestion();
        break;
      case "menu":
        if (tray) tray.popUpContextMenu();
        else
          Menu.buildFromTemplate([
            { label: s().hideBubble, click: () => setBubbleEnabled(false) },
          ]).popup();
        break;
      case "hide":
        setBubbleEnabled(false);
        break;
      default:
    }
  });

  // The parts of the floating button that take the pointer (watchPointer).
  ipcMain.on("bubble:rects", (event, rects) => {
    if (!bubble || event.sender !== bubble.webContents || !Array.isArray(rects))
      return;
    hotRects = rects
      .slice(0, 8)
      .map((r) => ({
        x: Number(r?.x) || 0,
        y: Number(r?.y) || 0,
        width: Math.max(0, Number(r?.width) || 0),
        height: Math.max(0, Number(r?.height) || 0),
      }))
      .filter((r) => r.width && r.height);
  });

  // Dragging the button up or down the edge (or to the other side).
  ipcMain.on("bubble:drag", (event, phase) => {
    if (!bubble || event.sender !== bubble.webContents) return;
    debug?.(`drag ${phase}`);
    if (phase === "press") {
      // Where the pointer holds the window: taken now, before it moves.
      const point = screen.getCursorScreenPoint();
      const bounds = bubble.getBounds();
      grip = { dx: point.x - bounds.x, dy: point.y - bounds.y, at: Date.now() };
      return;
    }
    if (phase === "start") {
      dragSide = bubbleSide();
      const point = screen.getCursorScreenPoint();
      const bounds = bubble.getBounds();
      const held = grip && Date.now() - grip.at < 10_000 ? grip : null;
      drag = {
        dx: held ? held.dx : point.x - bounds.x,
        dy: held ? held.dy : point.y - bounds.y,
        timer: setInterval(() => {
          if (!bubble || bubble.isDestroyed()) return;
          const now = screen.getCursorScreenPoint();
          bubble.setBounds({
            x: now.x - drag.dx,
            y: now.y - drag.dy,
            width: BUBBLE_W,
            height: BUBBLE_H,
          });
        }, 16),
      };
    } else if (drag) {
      clearInterval(drag.timer);
      drag = null;
      dragEndedAt = Date.now();
      // It stays where it was let go, on any screen. The window was moved
      // with the button on the side it had; that side may change now.
      const bounds = bubble.getBounds();
      const out = CIRCLE / 2 + CIRCLE_GAP;
      settings.x = Math.round(dragSide === "left" ? bounds.x + out : bounds.x + BUBBLE_W - out);
      settings.cy = Math.round(bounds.y + BUBBLE_H / 2);
      settings.side = bubbleSide();
      save();
      bubble.setBounds(bubbleBounds());
      push();
    }
  });

  screen.on("display-metrics-changed", () => bubble?.setBounds(bubbleBounds()));
  screen.on("display-removed", () => bubble?.setBounds(bubbleBounds()));

  /**
   * Mifrat's own window came to the front (true) or went behind another app,
   * was hidden or minimized (false). In front it has the meeting control and
   * the chat itself, so the floating button hides rather than cover the page
   * and show the meeting twice; it comes back, on top, once Mifrat is not.
   * @param {boolean} active
   */
  function setMainActive(active) {
    if (mainActive === !!active) return;
    mainActive = !!active;
    if (mainActive) {
      if (state.dictation) return;
      // Under the pointer (a press, a drag, its menu) the button stays; it
      // steps aside once the pointer leaves (watchPointer).
      if (pointerOver || drag) return;
      stopPointerWatch();
      if (bubble && !bubble.isDestroyed()) bubble.hide();
      return;
    }
    if (!settings.bubble) return;
    // After the other window has taken the front, so the button stays above it.
    setTimeout(() => {
      if (mainActive) return;
      showBubble();
      if (bubble && !bubble.isDestroyed()) {
        bubble.setAlwaysOnTop(true, "floating");
        bubble.moveTop();
      }
      push();
    }, 120);
  }

  /** The log: each window's state when it changes, and the app coming to the front. */
  function watchForLog() {
    let last = "";
    setInterval(() => {
      const line = JSON.stringify(
        BrowserWindow.getAllWindows().map((w) => ({
          window: w === bubble ? "button" : w === panel ? "panel" : w === chat ? "chat" : "main",
          shown: w.isVisible(),
          front: w.isFocused(),
          focusable: w.isFocusable(),
          bounds: w.getBounds(),
        })),
      );
      if (line === last) return;
      last = line;
      debug(`windows ${line}`);
    }, 100).unref();
    app.on("did-become-active", () => debug("app active"));
    app.on("activate", () => debug("app reopen"));
  }

  return {
    setMainActive,
    /** The pointer is on the floating button (or was a moment ago). */
    engaged,
    /** Mifrat is opened on purpose: its window may take the focus at once. */
    releaseMain,
    start() {
      if (debug) watchForLog();
      setupTray();
      if (settings.bubble) showBubble();
    },
    /** The page's meeting state (main.js "mifrat:meeting-state"). */
    setMeeting(meeting, language) {
      const before = state.meeting.phase;
      state.meeting = meeting;
      if (language && language !== state.lang) {
        state.lang = language;
        rebuildTrayMenu();
      }
      if (before !== meeting.phase) {
        rebuildTrayMenu();
        // A meeting started: an offer to start one is answered.
        if (
          ["recording", "starting"].includes(meeting.phase) &&
          state.suggestion?.kind !== "call-ended"
        )
          clearSuggestion();
        if (meeting.phase === "idle" && state.suggestion?.kind === "call-ended")
          clearSuggestion();
      }
      push();
    },
    /** An update is downloaded: the tray offers the restart. */
    setUpdate(version) {
      state.update = String(version || "");
      rebuildTrayMenu();
    },
    suggest,
    clearSuggestion,
    suggestion: () => state.suggestion,
    /**
     * A short chip out of the button, gone by itself: a task or a note Julius
     * heard in the meeting ("mark", when the person keeps them on), or a
     * notice. False when there is no button to show it.
     * @param {{ kind?: string, label?: string, text: string, ms?: number }} chip
     */
    chip(chip) {
      if (!settings.bubble || !bubble || bubble.isDestroyed()) return false;
      if (chip.kind === "mark" && !settings.show.marks) return true;
      if (!bubble.isVisible()) return chip.kind === "mark";
      bubble.webContents.send("bubble:chip", {
        kind: String(chip.kind || "note").replace(/[^a-z]/g, ""),
        label: String(chip.label || "").slice(0, 40),
        text: String(chip.text || "").slice(0, 200),
        ms: Math.min(Math.max(Number(chip.ms) || 6000, 1500), 20_000),
      });
      return true;
    },
    /**
     * Dictation inside the button (dictation.js): listening with the voice's
     * level, writing it down, or null when it is over. The button shows for
     * it even over Mifrat's own window. False when the button is turned off
     * (dictation.js shows its own pill then).
     * @param {null | { phase: string, level?: number, handsFree?: boolean }} view
     */
    setDictation(view) {
      if (!settings.bubble) return false;
      const was = !!state.dictation;
      state.dictation = view
        ? { phase: String(view.phase), level: Number(view.level) || 0, handsFree: !!view.handsFree }
        : null;
      if (state.dictation) showBubble();
      else if (was && mainActive && bubble && !bubble.isDestroyed()) {
        stopPointerWatch();
        bubble.hide();
      }
      push();
      return true;
    },
    detectCalls: () => settings.detectCalls,
    strings: s,
    /** The page's language ("he", "en", …), "" before the page said. */
    lang: () => state.lang,
    /** The tray menu again (dictation.js changed a setting). */
    rebuildTrayMenu,
    /** Shown once: closing the window keeps Mifrat running. */
    closeHint() {
      if (settings.closeHintShown || !Notification.isSupported()) return;
      settings.closeHintShown = true;
      save();
      new Notification({ title: s().stillRunning, body: s().stillRunningBody }).show();
    },
    openChat,
    hideChat,
    destroy() {
      tray?.destroy();
      tray = null;
    },
  };
}

module.exports = { createOverlay };
