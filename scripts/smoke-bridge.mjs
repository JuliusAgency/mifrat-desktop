// mac-smoke / mac-check: checks, through the app's debugging port, that the
// page on mifrat.com got the desktop bridge (preload.js) and that it answers.
// On a Mac it also starts the system-audio tap (Core Audio, systemAudio.js)
// for a few seconds while a sound plays and reports what arrived.
// Usage: node scripts/smoke-bridge.mjs [port]
import { spawn } from "node:child_process";

const port = process.argv[2] || "9222";
const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = pages.find((p) => p.type === "page" && p.url.startsWith("https://mifrat.com"));
if (!page) throw new Error("no mifrat.com page");

function evaluate(expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    ws.onopen = () =>
      ws.send(JSON.stringify({
        id: 1,
        method: "Runtime.evaluate",
        params: { expression, awaitPromise: true, returnByValue: true },
      }));
    ws.onmessage = (m) => {
      const data = JSON.parse(m.data);
      if (data.id === 1) { ws.close(); resolve(data.result?.result?.value); }
    };
    ws.onerror = reject;
  });
}

const value = await evaluate(
  `(async () => { const b = window.mifratDesktop; if (!b) return "missing"; b.setBadge(2); b.setBadge(0); return JSON.stringify({ keys: Object.keys(b), version: b.version, platform: b.platform, folder: await b.localFolder("smoke") }); })()`,
);
console.log("bridge:", value);
const bridge = JSON.parse(value === "missing" ? "{}" : value);
for (const key of ["setBadge", "notify", "runLocal", "localFolder", "prepareSystemAudio", "setRecording"])
  if (!bridge.keys?.includes(key)) throw new Error(`bridge lacks ${key}`);

if (bridge.platform === "darwin") {
  // Something audible while the tap listens.
  const sound = spawn("sh", ["-c", "sleep 1; for i in 1 2 3; do afplay /System/Library/Sounds/Glass.aiff; done"], { stdio: "ignore" });
  const tap = JSON.parse(
    await evaluate(`(async () => {
      const b = window.mifratDesktop;
      const armed = await b.prepareSystemAudio();
      if (armed.mode !== "pcm") return JSON.stringify({ armed });
      let chunks = 0, bytes = 0, peak = 0, ended = "";
      const off = b.onSystemAudio((chunk) => {
        chunks++; bytes += chunk.byteLength;
        const v = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        for (let i = 0; i + 1 < chunk.byteLength; i += 2) peak = Math.max(peak, Math.abs(v.getInt16(i, true)) / 32768);
      }, (reason) => { ended = reason; });
      await new Promise((r) => setTimeout(r, 5000));
      off(); b.stopSystemAudio();
      return JSON.stringify({ armed, chunks, bytes, peak: +peak.toFixed(3), ended });
    })()`),
  );
  sound.kill();
  console.log("mac system audio:", JSON.stringify(tap));
  const [major, minor] = (process.env.DARWIN_RELEASE || "").split(".").map(Number);
  const tapExpected = !process.env.DARWIN_RELEASE || major > 23 || (major === 23 && minor >= 2);
  if (tapExpected) {
    if (tap.armed?.mode !== "pcm") throw new Error("expected the Core Audio tap on this macOS");
    // The helper must start and keep running. GitHub's Macs are virtual
    // machines whose taps deliver no audio at all (checked: even a shell with
    // the permission gets 0 bytes), so audio flow is checked on a real Mac.
    if (tap.ended && tap.ended !== "stopped") throw new Error(`the tap stopped: ${tap.ended}`);
  }
}
