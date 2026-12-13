// The dictation pill's only bridge (dictation.html): it receives what to show.
// It sends nothing; the pill never takes the pointer or the keyboard.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("dictationPill", {
  onState: (listener) =>
    ipcRenderer.on("dictation:state", (_event, state) => listener(state)),
});
