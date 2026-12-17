// The floating button's and tray panel's only bridge (bubble.html): button
// presses go to main.js / overlay.js, which decides what they do.
const { contextBridge, ipcRenderer } = require("electron");

const ACTIONS = new Set([
  "toggle-meeting",
  "open",
  "transcript",
  "chat",
  "toggle-chat",
  "accept",
  "note",
  "dismiss",
  "menu",
  "hide",
  "dictation-permission",
]);
const SETTINGS = new Set(["marks", "words", "answers", "detectCalls", "dictation"]);

contextBridge.exposeInMainWorld("bubble", {
  action: (name) => {
    if (ACTIONS.has(name)) ipcRenderer.send("bubble:action", name);
  },
  /** The parts that take the pointer, in window coordinates. */
  rects: (rects) =>
    ipcRenderer.send(
      "bubble:rects",
      (Array.isArray(rects) ? rects : []).slice(0, 12).map((r) => ({
        x: Number(r?.x) || 0,
        y: Number(r?.y) || 0,
        width: Number(r?.width) || 0,
        height: Number(r?.height) || 0,
      })),
    ),
  /**
   * The pointer came onto one of those parts (true, with where it is in the
   * window), moved to another of them, or left them (false).
   */
  onPointer: (listener) =>
    ipcRenderer.on("bubble:pointer", (_event, over, point) => listener(!!over, point || null)),
  /** A setting on the rail's settings card: on or off. */
  setting: (key, on) => {
    if (SETTINGS.has(key)) ipcRenderer.send("bubble:setting", key, !!on);
  },
  drag: (phase) =>
    ipcRenderer.send("bubble:drag", ["press", "start"].includes(phase) ? phase : "end"),
  /** A chip to show for a moment: { kind, label, text, ms }. */
  onChip: (listener) =>
    ipcRenderer.on("bubble:chip", (_event, chip) => listener(chip)),
  onState: (listener) =>
    ipcRenderer.on("bubble:state", (_event, state) => listener(state)),
});
