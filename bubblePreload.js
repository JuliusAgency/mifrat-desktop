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
  hover: (over) => ipcRenderer.send("bubble:hover", !!over),
  drag: (phase) => ipcRenderer.send("bubble:drag", phase === "start" ? "start" : "end"),
  onState: (listener) =>
    ipcRenderer.on("bubble:state", (_event, state) => listener(state)),
});
