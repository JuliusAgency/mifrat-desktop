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
    /**
     * Runs a published flow (`flowId`) on this computer: Claude Code in the
     * project's folder with the Julius plugin's julius-flow skill, for one
     * task (`sprint_task`, `task_fix`) or a whole sprint (`sprint`). The app
     * asks the person first. From 1.11.1 it runs as a Claude Code chat of this
     * app in Auto mode and resolves { ok: true, folder, localId } (open the chat
     * with ?local=<localId>) | { ok: false, reason }.
     */
    runFlowLocal: ({ projectId, projectName, flowId, flowName, runType, taskId, sprintName, title } = {}) =>
      ipcRenderer.invoke("mifrat:run-flow-local", {
        projectId: String(projectId || ""),
        projectName: String(projectName || ""),
        flowId: String(flowId || ""),
        flowName: String(flowName || ""),
        runType: String(runType || ""),
        taskId: String(taskId || ""),
        sprintName: String(sprintName || ""),
        title: String(title || ""),
      }),
    /**
     * Meeting recording: the computer's sound. Resolves { ok, platform, mode }:
     * mode "pcm" (macOS 14.2+) streams 16-bit mono PCM at `sampleRate` to
     * onSystemAudio() until stopSystemAudio(); mode "display" lets the next
     * getDisplayMedia() call (within 10 s) carry the sound instead.
     */
    prepareSystemAudio: () => ipcRenderer.invoke("mifrat:system-audio"),
    /** PCM chunks (Uint8Array) of the Mac's sound; returns an unsubscribe. */
    onSystemAudio: (listener, onEnd) => {
      const data = (_event, chunk) => listener(chunk);
      const end = (_event, reason) => onEnd?.(String(reason || ""));
      ipcRenderer.on("mifrat:system-audio-pcm", data);
      ipcRenderer.on("mifrat:system-audio-end", end);
      return () => {
        ipcRenderer.removeListener("mifrat:system-audio-pcm", data);
        ipcRenderer.removeListener("mifrat:system-audio-end", end);
      };
    },
    stopSystemAudio: () => ipcRenderer.send("mifrat:system-audio-stop"),
    /** While true, the computer does not sleep and closing the app asks first. */
    setRecording: (on) => ipcRenderer.send("mifrat:recording", !!on),
    /**
     * The page's meeting control is ready (1.9.1): the app sends a command it
     * kept while the page loaded, or asks it to continue a meeting that was
     * being recorded when the page reloaded.
     */
    meetingMounted: () => ipcRenderer.send("mifrat:meeting-mounted"),
    /**
     * The meeting's phase, clock and latest words, for the floating button
     * and the tray panel (1.3.0).
     */
    meetingState: ({ phase, seconds, line, hasSystemAudio, canNote } = {}) =>
      ipcRenderer.send("mifrat:meeting-state", {
        phase: String(phase || "idle"),
        seconds: Number(seconds) || 0,
        line: String(line || ""),
        hasSystemAudio: !!hasSystemAudio,
        canNote: !!canNote,
        lang: String(document.documentElement.lang || ""),
      }),
    /**
     * A task or a note heard in the meeting, or the person's own note
     * (1.14.0): the floating button shows it as a short chip. `label` is its
     * kind in the person's language ("Task", "Decision", "Noted").
     */
    meetingMark: ({ label, text } = {}) =>
      ipcRenderer.send("mifrat:meeting-mark", {
        label: String(label || ""),
        text: String(text || ""),
      }),
    /** A meeting is due: the floating button offers to transcribe it. */
    suggestMeeting: ({ kind, title, detail, path } = {}) =>
      ipcRenderer.send("mifrat:suggest-meeting", {
        kind: String(kind || "calendar"),
        title: String(title || ""),
        detail: String(detail || ""),
        path: String(path || ""),
      }),
    /**
     * Dictation anywhere (1.12.0): the page's control is up. The app sends
     * it { type: "dictation", action: "start" | "stop" | "cancel", id, clean }
     * as a "mifrat-desktop-command" event.
     */
    dictationMounted: () => ipcRenderer.send("mifrat:dictation-mounted"),
    /**
     * One dictation's news: phase "listening" (with the voice `level`, 0-1),
     * "working", "done" (with `text`) or "error" (with `reason`, "mic" when
     * the microphone could not open).
     */
    dictationState: ({ id, phase, level, text, reason } = {}) =>
      ipcRenderer.send("mifrat:dictation-state", {
        id: String(id || ""),
        phase: String(phase || ""),
        level: Number(level) || 0,
        text: String(text || ""),
        reason: String(reason || ""),
      }),
    /** From the quick chat window: open a Mifrat page in the main window. */
    openInMain: (path) => ipcRenderer.send("mifrat:open-in-main", String(path || "")),
    /** From the quick chat window (1.5.0): hide it (its close button). */
    hideChat: () => ipcRenderer.send("mifrat:hide-chat"),
    /**
     * Chat context from the project's folder on this computer (1.4.0):
     * its text files (folder map), the text of picked files, and choosing the
     * folder (a system dialog). Only that folder is ever read.
     */
    localFolderTree: (projectId) =>
      ipcRenderer.invoke("mifrat:local-tree", String(projectId || "")),
    localFolderRead: (projectId, paths) =>
      ipcRenderer.invoke(
        "mifrat:local-read",
        String(projectId || ""),
        Array.isArray(paths) ? paths.map(String).slice(0, 30) : [],
      ),
    chooseLocalFolder: (projectId, projectName) =>
      ipcRenderer.invoke(
        "mifrat:local-choose",
        String(projectId || ""),
        String(projectName || ""),
      ),
    /**
     * Local work (1.6.0): Claude Code / Codex sessions on this computer, in
     * the folder remembered for the project. The page sends only text and
     * choices; agent is "claude" | "codex", mode "default" | "acceptEdits" |
     * "plan" | "auto" (1.11.0; Claude Code's auto mode, "acceptEdits" for
     * Codex), model and effort (1.12.0) a name and a level, decision
     * "allow" | "allowSession" | "deny".
     */
    sessions: {
      agents: () => ipcRenderer.invoke("mifrat:session-agents"),
      list: () => ipcRenderer.invoke("mifrat:session-list"),
      read: (id) => ipcRenderer.invoke("mifrat:session-read", String(id || "")),
      start: ({ agent, mode, model, effort, projectId, projectName, prompt, folderId, tags } = {}) =>
        ipcRenderer.invoke("mifrat:session-start", {
          agent: String(agent || ""),
          mode: String(mode || ""),
          projectId: String(projectId || ""),
          projectName: String(projectName || ""),
          prompt: String(prompt || ""),
          // 1.8.0: a chat without a project runs in a folder picked for it.
          folderId: String(folderId || ""),
          tags: Array.isArray(tags) ? tags.map(String).slice(0, 12) : [],
          // 1.12.0: the chat's model and effort ("" = the agent's own);
          // localSessions.js checks them before they reach the agent.
          model: String(model || ""),
          effort: String(effort || ""),
        }),
      /** 1.8.0: the chat's name in Chat history. */
      rename: (id, title) =>
        ipcRenderer.invoke("mifrat:session-rename", String(id || ""), String(title || "")),
      /** 1.8.0: the chat's tags. */
      setTags: (id, tags) =>
        ipcRenderer.invoke(
          "mifrat:session-tags",
          String(id || ""),
          Array.isArray(tags) ? tags.map(String).slice(0, 12) : [],
        ),
      /** 1.8.0: folders picked for chats without a project ({ id, name }). */
      folders: () => ipcRenderer.invoke("mifrat:session-folders"),
      /** 1.8.0: pick a folder in the system dialog; { id, name } or null. */
      chooseFolder: () => ipcRenderer.invoke("mifrat:session-choose-folder"),
      send: (id, text) =>
        ipcRenderer.invoke("mifrat:session-send", String(id || ""), String(text || "")),
      answer: (id, askId, decision) =>
        ipcRenderer.invoke(
          "mifrat:session-answer",
          String(id || ""),
          String(askId || ""),
          String(decision || ""),
        ),
      stop: (id) => ipcRenderer.invoke("mifrat:session-stop", String(id || "")),
      close: (id) => ipcRenderer.invoke("mifrat:session-close", String(id || "")),
      remove: (id) => ipcRenderer.invoke("mifrat:session-remove", String(id || "")),
      /** Every step and status change; returns an unsubscribe. */
      onEvent: (listener) => {
        const handler = (_event, payload) => listener(payload);
        ipcRenderer.on("mifrat:session-event", handler);
        return () => ipcRenderer.removeListener("mifrat:session-event", handler);
      },
    },
    /** The folder remembered for a project, or "" when none is set yet. */
    localFolder: (projectId) =>
      ipcRenderer.invoke("mifrat:local-folder", String(projectId || "")),
  });
}
