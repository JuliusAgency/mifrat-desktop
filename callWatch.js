// Notices when a call starts on this computer, so Mifrat can offer to
// transcribe it (like Granola / Wispr Flow): it watches which apps are using
// the microphone. Nothing is recorded or heard here; only app names are seen.
//
// - Windows: the Privacy settings' own record of microphone use
//   (HKCU\...\CapabilityAccessManager\ConsentStore\microphone): an app whose
//   LastUsedTimeStop is 0 is using the microphone right now. No permission.
// - macOS 14+: the micwatch helper (native/micwatch.swift), which reads Core
//   Audio's process list. No permission.
//
// Only calling apps count (Zoom, Teams, Meet in a browser, WhatsApp, Slack,
// FaceTime…), and only after a few seconds of use, so a quick voice note or
// dictation doesn't trigger an offer.

const { execFile, spawn } = require("node:child_process");
const path = require("node:path");

const POLL_MS = 1_500;
/** A call app must hold the microphone this long before it counts. */
const SETTLE_MS = 2_000;

/** Known calling apps: a substring of the exe / bundle id → the name shown. */
const CALL_APPS = [
  ["zoom", "Zoom"],
  ["cpthost", "Zoom"],
  ["teams", "Microsoft Teams"],
  ["webex", "Webex"],
  ["slack", "Slack"],
  ["discord", "Discord"],
  ["whatsapp", "WhatsApp"],
  ["facetime", "FaceTime"],
  ["skype", "Skype"],
  ["telegram", "Telegram"],
  ["gotomeeting", "GoTo Meeting"],
  ["ringcentral", "RingCentral"],
  ["chrome", "browser"],
  ["msedge", "browser"],
  ["microsoftedge", "browser"],
  ["edgemac", "browser"],
  ["firefox", "browser"],
  ["safari", "browser"],
  ["webkit", "browser"],
  ["brave", "browser"],
  ["arc", "browser"],
  ["opera", "browser"],
  ["vivaldi", "browser"],
];

/** The calling app an id belongs to, or "" (not a calling app, or Mifrat). */
function callApp(id) {
  const key = String(id || "").toLowerCase();
  if (!key || key.includes("mifrat") || key.includes("electron")) return "";
  // "arc" alone would match too much: only Arc's own ids.
  for (const [needle, name] of CALL_APPS) {
    if (needle === "arc") {
      if (/(^|[.#\\/])arc(\.exe|$|\.)|company\.thebrowser/.test(key)) return name;
      continue;
    }
    if (key.includes(needle)) return name;
  }
  return "";
}

/** Windows: the apps using the microphone now, from `reg query` output. Exported for tests. */
function parseConsentStore(output) {
  const inUse = [];
  let current = "";
  for (const raw of String(output).split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("HKEY_")) current = line;
    else if (/^LastUsedTimeStop\s+REG_QWORD\s+0x0+$/i.test(line) && current) {
      const name = current.split("\\").pop() || "";
      // NonPackaged keys are paths with # for \: keep the exe name.
      inUse.push(name.includes("#") ? name.split("#").pop() : name);
    }
  }
  return inUse;
}

function windowsInUse() {
  return new Promise((resolve) => {
    execFile(
      "reg",
      [
        "query",
        "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone",
        "/s",
        "/v",
        "LastUsedTimeStop",
      ],
      { windowsHide: true, timeout: 5_000 },
      (error, stdout) => resolve(error ? [] : parseConsentStore(stdout)),
    );
  });
}

/**
 * Starts watching. `onChange(calls)` gets the names of the calling apps that
 * have been using the microphone for a few seconds, whenever that set changes.
 * Returns stop().
 * @param {(calls: string[]) => void} onChange
 */
function watchCalls(onChange) {
  /** id → since when it has been using the microphone */
  const since = new Map();
  let reported = "";
  let stopped = false;

  const update = (ids) => {
    const now = Date.now();
    const current = new Set(ids.filter((id) => callApp(id)));
    for (const id of [...since.keys()]) if (!current.has(id)) since.delete(id);
    for (const id of current) if (!since.has(id)) since.set(id, now);
    const settled = [
      ...new Set(
        [...since.entries()]
          .filter(([, start]) => now - start >= SETTLE_MS)
          .map(([id]) => callApp(id)),
      ),
    ].sort();
    const key = settled.join("|");
    if (key !== reported) {
      reported = key;
      onChange(settled);
    }
  };

  if (process.platform === "win32") {
    let timer = null;
    const tick = async () => {
      if (stopped) return;
      update(await windowsInUse());
      timer = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }

  if (process.platform === "darwin") {
    const helper = path.join(process.resourcesPath || "", "micwatch");
    let child = null;
    let latest = [];
    let timer = null;
    const launch = () => {
      if (stopped) return;
      try {
        child = spawn(helper, [], { stdio: ["pipe", "pipe", "ignore"] });
      } catch {
        return;
      }
      let buffer = "";
      child.stdout.on("data", (data) => {
        buffer += data;
        let newline;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          try {
            const message = JSON.parse(line);
            if (Array.isArray(message.apps)) latest = message.apps.map(String);
          } catch {
            /* not a line of ours */
          }
        }
      });
      child.on("error", () => {});
      // Crashed: try again a little later (never in a tight loop).
      child.on("exit", () => {
        child = null;
        if (!stopped) setTimeout(launch, 30_000);
      });
    };
    launch();
    // The settle time needs a clock, not only the helper's change events.
    timer = setInterval(() => update(latest), POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
      child?.stdin?.end();
      child?.kill();
    };
  }

  return () => {};
}

module.exports = { watchCalls, callApp, parseConsentStore };
