// Local work: Claude Code and Codex sessions that Mifrat starts and drives on
// this computer (the "Local work" page, 1.6.0).
//
// The app runs the person's own installed `claude` (stream-json, with its
// permission questions sent to us over stdio) or `codex app-server`
// (JSON-RPC). Every step streams to the Mifrat page; each permission question
// waits for the person's Allow / Deny there. A session only ever runs in the
// folder remembered for its project (picked by the person in a system
// dialog), and the page supplies text only: never a command, a path or a flag.
// Sessions and their steps stay on this computer (userData/local-sessions).
// Electron loads on first use, so the pure helpers below load in a test.
const electronApp = () => require("electron").app;
const { spawn, spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const AGENTS = ["claude", "codex"];
// "auto" is Claude Code's auto mode: safe actions run on their own, risky ones
// still come as permission cards. Codex has none; it runs as "acceptEdits".
const MODES = ["default", "acceptEdits", "plan", "auto"];
const MAX_TEXT = 60_000;
const MAX_ENTRIES = 600;
const MAX_OUTPUT = 4_000;
const RESUME_ID = /^[\w-]{6,80}$/;
// The model and effort a person picked for a chat (1.12.0). An effort comes
// from the agent's own list; a model is only a name in the shape the CLIs
// take ("opus", "gpt-5.6-sol", "claude-opus-4[1m]"): no leading dash, space,
// quote or shell character, since a .cmd shim runs through the shell.
const EFFORTS = {
  claude: ["low", "medium", "high", "xhigh", "max"],
  codex: ["low", "medium", "high", "xhigh"],
};
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:\[\]-]{0,99}$/;

/** A chat's model and effort, each "" (the agent's default) unless valid. */
function agentChoice(agent, req) {
  const model = String(req?.model ?? "").trim();
  const effort = String(req?.effort ?? "").trim();
  return {
    model: MODEL_NAME.test(model) ? model : "",
    effort: (EFFORTS[agent] || []).includes(effort) ? effort : "",
  };
}

/** Claude Code's flags for a chat's model and effort; none for the defaults. */
function claudeChoiceArgs(record) {
  const { model, effort } = agentChoice("claude", record);
  return [...(model ? ["--model", model] : []), ...(effort ? ["--effort", effort] : [])];
}

/** Codex's turn/start fields for a chat's model and effort (they hold for later turns). */
function codexChoice(record) {
  const { model, effort } = agentChoice("codex", record);
  return { ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
}

const dataDir = () => path.join(electronApp().getPath("userData"), "local-sessions");
const recentFile = () => path.join(electronApp().getPath("userData"), "local-recent-folders.json");
const MAX_TAGS = 12;

/** Tags as the person typed them: trimmed, without "#", unique, short. */
function cleanTags(tags) {
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(tags) ? tags : []) {
    const tag = String(raw || "").replace(/^#+/, "").replace(/\s+/g, " ").trim().slice(0, 32);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

// Folders picked for chats that have no project: the page sees only an id
// and a name, never the path, and can only pick from what the person chose
// in the system dialog.
function readRecent() {
  try {
    const list = JSON.parse(fs.readFileSync(recentFile(), "utf8"));
    return Array.isArray(list) ? list.filter((f) => f && f.id && f.path) : [];
  } catch {
    return [];
  }
}
function writeRecent(list) {
  try {
    fs.mkdirSync(path.dirname(recentFile()), { recursive: true });
    fs.writeFileSync(recentFile(), JSON.stringify(list.slice(0, 20), null, 2));
  } catch {
    /* only a convenience */
  }
}

// ---- Finding the installed tools --------------------------------------------

function searchDirs() {
  const home = os.homedir();
  const extra =
    process.platform === "win32"
      ? [
          path.join(home, ".local", "bin"),
          path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "npm"),
          path.join(process.env.LOCALAPPDATA || "", "Programs", "claude"),
        ]
      : [
          path.join(home, ".local", "bin"),
          path.join(home, ".claude", "local"),
          path.join(home, ".npm-global", "bin"),
          path.join(home, ".volta", "bin"),
          "/opt/homebrew/bin",
          "/usr/local/bin",
          "/usr/bin",
        ];
  const fromPath = String(process.env.PATH || "").split(path.delimiter);
  return [...new Set([...fromPath, ...extra].filter(Boolean))];
}

/** The installed executable for `name`, or "". */
function findTool(name) {
  const exts = process.platform === "win32" ? [".exe", ".cmd", ".bat"] : [""];
  for (const dir of searchDirs())
    for (const ext of exts) {
      const file = path.join(dir, name + ext);
      try {
        if (fs.statSync(file).isFile()) return file;
      } catch {
        /* not here */
      }
    }
  return "";
}

function agents() {
  return { claude: !!findTool("claude"), codex: !!findTool("codex") };
}

// Only fixed flags reach the command line; a .cmd shim (npm installs on
// Windows) has to go through the shell, so its path is quoted.
function launch(file, args, cwd) {
  const env = { ...process.env, PATH: searchDirs().join(path.delimiter) };
  const viaShell = /\.(cmd|bat)$/i.test(file);
  return spawn(viaShell ? `"${file}"` : file, args, {
    cwd,
    env,
    shell: viaShell,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

/**
 * Ends a session's process and everything it started. On Windows a .cmd
 * shim runs under cmd.exe, and killing cmd.exe left Claude Code (and its
 * tools) running after Mifrat quit: taskkill /T ends the whole tree.
 * `wait`: at quit, finish before the app exits.
 */
function killTree(proc, wait = false) {
  if (!proc || proc.exitCode !== null) return;
  if (process.platform === "win32" && proc.pid) {
    const args = ["/pid", String(proc.pid), "/T", "/F"];
    try {
      if (wait) spawnSync("taskkill", args, { windowsHide: true, timeout: 3000 });
      else spawn("taskkill", args, { windowsHide: true, stdio: "ignore" });
      return;
    } catch {
      /* fall back to the process itself */
    }
  }
  try {
    proc.kill();
  } catch {
    /* gone already */
  }
}

function lines(stream, onLine) {
  let buffer = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    buffer += chunk;
    let at;
    while ((at = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (!line) continue;
      try {
        onLine(JSON.parse(line));
      } catch {
        /* not a protocol line */
      }
    }
  });
}

const clip = (value, max = MAX_OUTPUT) => {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return text.length > max ? `${text.slice(0, max)}…` : text;
};

/** One line that says what a tool call does. */
function toolSummary(name, input = {}) {
  const value =
    input.command ||
    input.file_path ||
    input.notebook_path ||
    input.path ||
    input.pattern ||
    input.url ||
    input.query ||
    input.description ||
    input.prompt ||
    "";
  return clip(Array.isArray(value) ? value.join(" ") : String(value), 300);
}

// ---- Sessions -----------------------------------------------------------------

function createLocalSessions({ emit, folderFor, pickFolder }) {
  /** @type {Map<string, any>} */
  const sessions = new Map();
  let loaded = false;

  const fileOf = (id) => path.join(dataDir(), `${id}.json`);

  function load() {
    if (loaded) return;
    loaded = true;
    let names = [];
    try {
      names = fs.readdirSync(dataDir()).filter((n) => n.endsWith(".json"));
    } catch {
      return;
    }
    for (const name of names) {
      try {
        const saved = JSON.parse(fs.readFileSync(path.join(dataDir(), name), "utf8"));
        if (!saved?.record?.id) continue;
        const record = saved.record;
        // Nothing survives a restart of the app: whatever was live is over.
        if (!["done", "error", "stopped"].includes(record.status))
          record.status = "stopped";
        sessions.set(record.id, { record, entries: saved.entries || [], proc: null });
      } catch {
        /* a damaged file is skipped */
      }
    }
  }

  const timers = new Map();
  function save(session) {
    clearTimeout(timers.get(session.record.id));
    timers.set(
      session.record.id,
      setTimeout(() => {
        try {
          fs.mkdirSync(dataDir(), { recursive: true });
          fs.writeFileSync(
            fileOf(session.record.id),
            JSON.stringify({ record: session.record, entries: session.entries }),
          );
        } catch {
          /* best effort */
        }
      }, 400),
    );
  }

  function publicRecord(record) {
    return { ...record };
  }

  function touch(session, patch = {}) {
    Object.assign(session.record, patch, { updatedAt: Date.now() });
    save(session);
    emit({ id: session.record.id, record: publicRecord(session.record) });
  }

  function add(session, entry) {
    const full = { id: crypto.randomUUID(), at: Date.now(), ...entry };
    session.entries.push(full);
    if (session.entries.length > MAX_ENTRIES)
      session.entries.splice(0, session.entries.length - MAX_ENTRIES);
    session.record.updatedAt = Date.now();
    save(session);
    emit({ id: session.record.id, record: publicRecord(session.record), entry: full });
    return full;
  }

  function update(session, entryId, patch) {
    const entry = session.entries.find((e) => e.id === entryId);
    if (!entry) return;
    Object.assign(entry, patch);
    save(session);
    emit({ id: session.record.id, record: publicRecord(session.record), entry });
  }

  // ---- Claude Code ----------------------------------------------------------

  function startClaude(session, firstText) {
    const { record } = session;
    const args = [
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
      // Text streams in as it is written, like Julius's own replies.
      "--include-partial-messages",
      "--permission-prompt-tool",
      "stdio",
      "--permission-mode",
      record.mode,
      // Checked again: a resumed chat reads them from its saved record.
      ...claudeChoiceArgs(record),
    ];
    if (record.agentSessionId && RESUME_ID.test(record.agentSessionId))
      args.push("--resume", record.agentSessionId);
    const proc = launch(findTool("claude"), args, record.folder);
    session.proc = proc;
    session.tools = new Map();
    // Text being streamed, per model message: its entries in order.
    const streams = new Map();
    let streamingMessage = "";
    const initId = crypto.randomUUID();
    const write = (message) => {
      if (proc.stdin.writable) proc.stdin.write(`${JSON.stringify(message)}\n`);
    };
    session.write = write;
    /** The entry a sub-agent's step belongs under (its Task call), if any. */
    const parentOf = (m) =>
      m.parent_tool_use_id ? session.tools.get(m.parent_tool_use_id) || "" : "";
    session.sendText = (text) =>
      write({
        type: "user",
        message: { role: "user", content: text },
        parent_tool_use_id: null,
        session_id: record.agentSessionId || "",
      });
    session.interrupt = () =>
      write({
        type: "control_request",
        request_id: crypto.randomUUID(),
        request: { subtype: "interrupt" },
      });
    session.answer = (ask, decision) => {
      const response =
        decision === "deny"
          ? { behavior: "deny", message: "The person declined this in Mifrat." }
          : {
              behavior: "allow",
              updatedInput: ask.input || {},
              ...(decision === "allowSession" && ask.suggestions?.length
                ? { updatedPermissions: ask.suggestions }
                : {}),
            };
      write({
        type: "control_response",
        response: { subtype: "success", request_id: ask.requestId, response },
      });
    };

    lines(proc.stdout, (m) => {
      if (m.type === "system" && m.subtype === "init") {
        touch(session, { agentSessionId: m.session_id || record.agentSessionId, status: "running" });
      } else if (m.type === "control_response" && m.response?.request_id === initId) {
        // The session's slash commands (built-in, the person's and the
        // project's), for the composer's "/" list.
        const commands = (m.response?.response?.commands || [])
          .filter((c) => c && typeof c.name === "string")
          .slice(0, 300)
          .map((c) => ({
            name: c.name.slice(0, 80),
            description: String(c.description || "").slice(0, 200),
            argumentHint: String(c.argumentHint || "").slice(0, 80),
          }));
        touch(session, { commands });
      } else if (m.type === "stream_event" && !m.parent_tool_use_id) {
        const event = m.event || {};
        if (event.type === "message_start") streamingMessage = event.message?.id || "";
        else if (event.type === "content_block_start" && event.content_block?.type === "text") {
          const entry = add(session, { kind: "text", text: "", streaming: true });
          const list = streams.get(streamingMessage) || [];
          list.push(entry.id);
          streams.set(streamingMessage, list);
        } else if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
          const list = streams.get(streamingMessage) || [];
          const entryId = list[list.length - 1];
          const entry = session.entries.find((e) => e.id === entryId);
          if (entry && entry.streaming)
            update(session, entryId, { text: clip(entry.text + (event.delta.text || ""), MAX_TEXT) });
        }
      } else if (m.type === "assistant") {
        const parentId = parentOf(m);
        const pending = streams.get(m.message?.id || "") || [];
        for (const block of m.message?.content || []) {
          if (block.type === "text" && block.text?.trim()) {
            // The streamed entry becomes the final text; else a new one.
            const streamedId = parentId ? "" : pending.find((id) =>
              session.entries.find((e) => e.id === id && e.streaming),
            );
            if (streamedId)
              update(session, streamedId, { text: clip(block.text, MAX_TEXT), streaming: false });
            else add(session, { kind: "text", text: clip(block.text, MAX_TEXT), parentId });
          } else if (block.type === "tool_use") {
            const entry = add(session, {
              kind: "tool",
              name: block.name,
              summary: toolSummary(block.name, block.input),
              detail: clip(block.input, 2_000),
              status: "running",
              parentId,
            });
            session.tools.set(block.id, entry.id);
          }
        }
      } else if (m.type === "user" && Array.isArray(m.message?.content)) {
        for (const block of m.message.content) {
          if (block.type !== "tool_result") continue;
          const entryId = session.tools.get(block.tool_use_id);
          if (!entryId) continue;
          const output = Array.isArray(block.content)
            ? block.content.map((c) => c.text || "").join("\n")
            : block.content;
          update(session, entryId, {
            status: block.is_error ? "error" : "ok",
            output: clip(output || ""),
          });
        }
      } else if (m.type === "control_request") {
        if (m.request?.subtype === "can_use_tool") {
          const req = m.request;
          add(session, {
            kind: "ask",
            askId: m.request_id,
            name: req.display_name || req.tool_name,
            summary: toolSummary(req.tool_name, req.input),
            detail: clip(req.input, 2_000),
            canAllowSession: !!req.permission_suggestions?.length,
            answer: "",
          });
          session.asks.set(m.request_id, {
            requestId: m.request_id,
            input: req.input,
            suggestions: req.permission_suggestions || [],
          });
          touch(session, { status: "waiting" });
        } else {
          write({
            type: "control_response",
            response: { subtype: "error", request_id: m.request_id, error: "Not supported by Mifrat" },
          });
        }
      } else if (m.type === "result") {
        // Anything still marked as streaming is as complete as it gets.
        for (const entry of session.entries)
          if (entry.streaming) update(session, entry.id, { streaming: false });
        streams.clear();
        add(session, {
          kind: "result",
          text: clip(m.result || "", MAX_TEXT),
          isError: !!m.is_error,
          costUsd: Number(m.total_cost_usd) || 0,
        });
        touch(session, { status: "idle" });
      }
    });
    wireExit(session, proc);
    write({ type: "control_request", request_id: initId, request: { subtype: "initialize", hooks: null } });
    if (firstText) session.sendText(firstText);
  }

  // ---- Codex ------------------------------------------------------------------

  function startCodex(session, firstText) {
    const { record } = session;
    const proc = launch(findTool("codex"), ["app-server"], record.folder);
    session.proc = proc;
    session.tools = new Map();
    let nextId = 1;
    const pending = new Map();
    const write = (message) => {
      if (proc.stdin.writable) proc.stdin.write(`${JSON.stringify(message)}\n`);
    };
    const request = (method, params) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        write({ id, method, params });
      });
    const policy =
      record.mode === "default"
        ? { approvalPolicy: "untrusted", sandbox: "workspace-write" }
        : record.mode === "plan"
          ? { approvalPolicy: "on-request", sandbox: "read-only" }
          : { approvalPolicy: "on-request", sandbox: "workspace-write" };
    let ready = null;
    session.sendText = (text) => {
      ready
        .then(() =>
          request("turn/start", {
            threadId: record.agentSessionId,
            input: [{ type: "text", text, text_elements: [] }],
            // On every turn: a resumed chat starts a new app-server.
            ...codexChoice(record),
          }),
        )
        .then((result) => {
          session.turnId = result?.turn?.id || session.turnId;
        })
        .catch((error) => fail(session, error));
    };
    session.interrupt = () => {
      if (session.turnId)
        request("turn/interrupt", {
          threadId: record.agentSessionId,
          turnId: session.turnId,
        }).catch(() => {});
    };
    session.answer = (ask, decision) => {
      write({
        id: ask.requestId,
        result: {
          decision:
            decision === "deny" ? "decline" : decision === "allowSession" ? "acceptForSession" : "accept",
        },
      });
    };

    const commandText = (item) =>
      Array.isArray(item.command) ? item.command.join(" ") : String(item.command || "");
    const changesText = (item) =>
      (item.changes || []).map((c) => `${c.kind?.type || c.kind || ""} ${c.path}`.trim()).join("\n");

    lines(proc.stdout, (m) => {
      if (m.id !== undefined && !m.method) {
        const waiter = pending.get(m.id);
        pending.delete(m.id);
        if (!waiter) return;
        if (m.error) waiter.reject(new Error(m.error.message || "Codex refused"));
        else waiter.resolve(m.result);
        return;
      }
      const p = m.params || {};
      if (m.id !== undefined && m.method) {
        if (
          m.method === "item/commandExecution/requestApproval" ||
          m.method === "item/fileChange/requestApproval"
        ) {
          const isCommand = m.method.includes("command");
          const key = `codex-${m.id}`;
          add(session, {
            kind: "ask",
            askId: key,
            name: isCommand ? "Command" : "Edit files",
            summary: clip(isCommand ? String(p.command || p.reason || "") : String(p.reason || p.grantRoot || ""), 300),
            detail: clip(p, 2_000),
            canAllowSession: true,
            answer: "",
          });
          session.asks.set(key, { requestId: m.id });
          touch(session, { status: "waiting" });
        } else write({ id: m.id, error: { code: -32601, message: "Not supported by Mifrat" } });
        return;
      }
      if (m.method === "item/started") {
        const item = p.item || {};
        if (item.type === "commandExecution" || item.type === "fileChange" || item.type === "mcpToolCall") {
          const entry = add(session, {
            kind: "tool",
            name: item.type === "commandExecution" ? "Command" : item.type === "fileChange" ? "Edit" : `${item.server}.${item.tool}`,
            summary: clip(item.type === "commandExecution" ? commandText(item) : item.type === "fileChange" ? changesText(item) : toolSummary("", item.arguments || {}), 300),
            detail: "",
            status: "running",
          });
          session.tools.set(item.id, entry.id);
        }
      } else if (m.method === "item/completed") {
        const item = p.item || {};
        if (item.type === "agentMessage" && item.text?.trim())
          add(session, { kind: "text", text: clip(item.text, MAX_TEXT) });
        const entryId = session.tools.get(item.id);
        if (entryId)
          update(session, entryId, {
            status: ["failed", "declined"].includes(item.status) || (item.exitCode ?? 0) !== 0 ? "error" : "ok",
            output: clip(item.aggregatedOutput || (item.changes || []).map((c) => c.diff || "").join("\n") || ""),
          });
      } else if (m.method === "turn/started") {
        session.turnId = p.turn?.id || session.turnId;
        touch(session, { status: "running" });
      } else if (m.method === "turn/completed") {
        const error = p.turn?.error?.message;
        if (error && error !== session.lastError)
          add(session, { kind: "error", text: clip(error, 2_000) });
        session.lastError = "";
        add(session, { kind: "result", text: "", isError: !!error, costUsd: 0 });
        touch(session, { status: "idle" });
      } else if (m.method === "error") {
        // Retries ("Reconnecting… 2/5") are noise; the turn reports the end.
        if (p.willRetry) return;
        session.lastError = String(p.error?.message || p.message || "Codex error");
        add(session, { kind: "error", text: clip(session.lastError, 2_000) });
      }
    });
    wireExit(session, proc);

    ready = request("initialize", {
      clientInfo: { name: "mifrat_desktop", title: "Mifrat", version: electronApp().getVersion() },
      capabilities: {},
    })
      .then(() => write({ method: "initialized" }))
      .then(() =>
        record.agentSessionId && RESUME_ID.test(record.agentSessionId)
          ? request("thread/resume", { threadId: record.agentSessionId, cwd: record.folder, ...policy })
          : request("thread/start", { cwd: record.folder, ...policy }),
      )
      .then((result) => {
        touch(session, { agentSessionId: result?.thread?.id || record.agentSessionId, status: "running" });
      });
    ready.catch((error) => fail(session, error));
    if (firstText) session.sendText(firstText);
  }

  // ---- Shared -------------------------------------------------------------------

  function fail(session, error) {
    add(session, { kind: "error", text: clip(String(error?.message || error), 2_000) });
    touch(session, { status: "error" });
  }

  function wireExit(session, proc) {
    let stderr = "";
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-4_000);
    });
    proc.on("error", (error) => fail(session, error));
    proc.on("exit", (code) => {
      if (session.proc !== proc) return;
      session.proc = null;
      if (!sessions.has(session.record.id)) return; // removed
      for (const entry of session.entries)
        if (entry.kind === "ask" && !entry.answer) entry.answer = "expired";
      session.asks.clear();
      if (session.record.status === "stopped") return touch(session);
      if (code && code !== 0) {
        add(session, { kind: "error", text: clip(stderr.trim() || `Exited with code ${code}`, 2_000) });
        return touch(session, { status: "error" });
      }
      touch(session, { status: "done" });
    });
  }

  function run(session, text) {
    session.asks = new Map();
    if (session.record.agent === "codex") startCodex(session, text);
    else startClaude(session, text);
  }

  // ---- What the page can ask --------------------------------------------------

  function list() {
    load();
    return [...sessions.values()]
      .map((s) => publicRecord(s.record))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  function read(id) {
    load();
    const session = sessions.get(String(id));
    return session ? { record: publicRecord(session.record), entries: session.entries } : null;
  }

  /**
   * @param {{ agent: string, mode: string, model?: string, effort?: string, projectId: string, projectName: string, prompt: string }} req
   */
  function start(req) {
    load();
    const agent = AGENTS.includes(req.agent) ? req.agent : "claude";
    const mode = MODES.includes(req.mode) ? req.mode : "default";
    const prompt = String(req.prompt || "").slice(0, MAX_TEXT).trim();
    if (!prompt) return { ok: false, reason: "empty" };
    if (!findTool(agent)) return { ok: false, reason: "not-installed" };
    // A project's chat runs in the project's folder; a chat without a
    // project in a folder the person picked for it.
    const folder = req.projectId
      ? folderFor(String(req.projectId))
      : recentFolder(String(req.folderId || ""));
    if (!folder) return { ok: false, reason: "no-folder" };
    const now = Date.now();
    const record = {
      id: crypto.randomUUID(),
      agent,
      mode,
      ...agentChoice(agent, req),
      projectId: String(req.projectId || ""),
      projectName: String(req.projectName || "").slice(0, 200),
      folder,
      title: prompt.split("\n")[0].slice(0, 120),
      tags: cleanTags(req.tags),
      status: "starting",
      agentSessionId: "",
      createdAt: now,
      updatedAt: now,
    };
    const session = { record, entries: [], proc: null, asks: new Map() };
    sessions.set(record.id, session);
    add(session, { kind: "user", text: prompt });
    run(session, prompt);
    return { ok: true, id: record.id };
  }

  /** A follow-up; a finished session is picked back up (resume). */
  function send(id, text) {
    load();
    const session = sessions.get(String(id));
    const message = String(text || "").slice(0, MAX_TEXT).trim();
    if (!session || !message) return { ok: false };
    if (!fs.existsSync(session.record.folder)) return { ok: false, reason: "no-folder" };
    add(session, { kind: "user", text: message });
    if (session.proc) {
      session.sendText(message);
      touch(session, { status: "running" });
    } else {
      touch(session, { status: "starting" });
      run(session, message);
    }
    return { ok: true };
  }

  function answer(id, askId, decision) {
    const session = sessions.get(String(id));
    const ask = session?.asks?.get(String(askId));
    if (!session || !ask || !["allow", "allowSession", "deny"].includes(decision)) return { ok: false };
    session.asks.delete(String(askId));
    session.answer(ask, decision);
    const entry = session.entries.find((e) => e.kind === "ask" && e.askId === String(askId));
    if (entry) update(session, entry.id, { answer: decision });
    touch(session, { status: session.asks.size ? "waiting" : "running" });
    return { ok: true };
  }

  /** Stops the current turn; the session can take a follow-up after. */
  function stop(id) {
    const session = sessions.get(String(id));
    if (!session?.proc) return { ok: false };
    session.interrupt();
    return { ok: true };
  }

  /** Ends the session's process (it can still be resumed with a follow-up). */
  function close(id) {
    const session = sessions.get(String(id));
    if (!session) return { ok: false };
    if (session.proc) {
      session.record.status = "stopped";
      killTree(session.proc);
    }
    return { ok: true };
  }

  function remove(id) {
    const session = sessions.get(String(id));
    if (!session) return { ok: false };
    sessions.delete(String(id));
    clearTimeout(timers.get(String(id)));
    if (session.proc) killTree(session.proc);
    try {
      fs.rmSync(fileOf(String(id)), { force: true });
    } catch {
      /* gone already */
    }
    return { ok: true };
  }

  function shutdown() {
    for (const session of sessions.values()) killTree(session.proc, true);
  }

  /** The path of a folder picked earlier, if it still exists. */
  function recentFolder(id) {
    const found = readRecent().find((f) => f.id === id);
    if (!found || !fs.existsSync(found.path)) return "";
    writeRecent([{ ...found, usedAt: Date.now() }, ...readRecent().filter((f) => f.id !== id)]);
    return found.path;
  }

  /** Folders picked for chats without a project, newest first (no paths). */
  function folders() {
    return readRecent()
      .filter((f) => fs.existsSync(f.path))
      .map((f) => ({ id: f.id, name: path.basename(f.path) || f.path }));
  }

  /** The system dialog: the person picks a folder; the page gets its id. */
  async function chooseFolder(win) {
    const picked = await pickFolder(win, "");
    if (!picked) return null;
    const list = readRecent();
    const existing = list.find((f) => f.path === picked);
    const entry = existing || { id: crypto.randomUUID(), path: picked };
    writeRecent([{ ...entry, usedAt: Date.now() }, ...list.filter((f) => f.id !== entry.id)]);
    return { id: entry.id, name: path.basename(picked) || picked };
  }

  function rename(id, title) {
    load();
    const session = sessions.get(String(id));
    const name = String(title || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!session || !name) return { ok: false };
    touch(session, { title: name });
    return { ok: true };
  }

  function setTags(id, tags) {
    load();
    const session = sessions.get(String(id));
    if (!session) return { ok: false };
    touch(session, { tags: cleanTags(tags) });
    return { ok: true };
  }

  return {
    agents,
    list,
    read,
    start,
    send,
    answer,
    stop,
    close,
    remove,
    rename,
    setTags,
    folders,
    chooseFolder,
    shutdown,
  };
}

module.exports = { createLocalSessions, toolSummary, agentChoice, claudeChoiceArgs, codexChoice };
