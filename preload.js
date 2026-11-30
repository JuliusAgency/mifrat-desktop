// The bridge the web app uses to reach the computer (src/lib/desktopApp.js).
//
// It exists only on mifrat.com: Stripe checkout and Apple's sign-in also load
// in this window, and they get nothing. main.js checks the sender again on
// every call, so a page that slipped past this check still gets refused.
const { contextBridge, ipcRenderer } = require("electron");

const TRUSTED = new Set(["https://mifrat.com", "https://www.mifrat.com"]);

if (TRUSTED.has(location.origin)) {
  contextBridge.exposeInMainWorld("mifratDesktop", {
    /** The installed app's version, e.g. "1.1.0". */
    version: ipcRenderer.sendSync("mifrat:version"),
    platform: process.platform,
    /** The number on the Dock / taskbar icon (0 clears it). */
    setBadge: (count) => ipcRenderer.send("mifrat:badge", Number(count) || 0),
    /**
     * A system notification. Clicking it brings the window forward and opens
     * `path` (a path on mifrat.com, e.g. "/ProjectManagement?id=…").
     */
    notify: ({ title, body, path, tag } = {}) =>
      ipcRenderer.send("mifrat:notify", {
        title: String(title || ""),
        body: String(body || ""),
        path: String(path || ""),
        tag: String(tag || ""),
      }),
    /**
     * Opens Claude Code in a terminal, in the folder the person picked for
     * this project, with `prompt` as the task. The app asks the person first.
     * Resolves { ok: true, folder } | { ok: false, reason }.
     */
    runLocal: ({ projectId, projectName, title, prompt } = {}) =>
      ipcRenderer.invoke("mifrat:run-local", {
        projectId: String(projectId || ""),
        projectName: String(projectName || ""),
        title: String(title || ""),
        prompt: String(prompt || ""),
      }),
    /** The folder remembered for a project, or "" when none is set yet. */
    localFolder: (projectId) =>
      ipcRenderer.invoke("mifrat:local-folder", String(projectId || "")),
  });
}
