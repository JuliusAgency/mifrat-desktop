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
  "dismiss",
  "menu",
  "hide",
]);

contextBridge.exposeInMainWorld("bubble", {
  action: (name) => {
    if (ACTIONS.has(name)) ipcRenderer.send("bubble:action", name);
  },
  /** The parts that take the pointer, in window coordinates. */
  rects: (rects) =>
    ipcRenderer.send(
      "bubble:rects",
      (Array.isArray(rects) ? rects : []).slice(0, 8).map((r) => ({
        x: Number(r?.x) || 0,
        y: Number(r?.y) || 0,
        width: Number(r?.width) || 0,
        height: Number(r?.height) || 0,
      })),
    ),
  /** The pointer came onto (true) or left (false) those parts. */
  onPointer: (listener) =>
    ipcRenderer.on("bubble:pointer", (_event, over) => listener(!!over)),
  drag: (phase) => ipcRenderer.send("bubble:drag", phase === "start" ? "start" : "end"),
  onState: (listener) =>
    ipcRenderer.on("bubble:state", (_event, state) => listener(state)),
});
