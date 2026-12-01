// The computer's own sound on a Mac (macOS 14.2+), the way meeting
// recorders do it: Apple's Core Audio process tap, through the small AudioTee
// helper (npm "audiotee", MIT, a signed-with-the-app universal binary). It
// needs only the "System Audio Recording" permission, not Screen Recording,
// and nothing of the screen is touched.
//
// The helper writes 16 kHz mono 16-bit PCM to stdout; this hands it to the
// page in small chunks (src/features/meetings/lib/meetingCapture.js mixes it
// with the microphone). Older Macs and Windows use the screen-capture route
// in main.js instead.
const { spawn } = require("node:child_process");
const os = require("node:os");
const path = require("node:path");

const SAMPLE_RATE = 16_000;

/** Core Audio taps exist from macOS 14.2 (Darwin 23.2). */
function tapSupported() {
  if (process.platform !== "darwin") return false;
  const [major, minor] = os.release().split(".").map(Number);
  return major > 23 || (major === 23 && minor >= 2);
}

function binaryPath() {
  // Executables cannot run from inside app.asar: electron-builder unpacks it.
  return path
    .join(__dirname, "node_modules", "audiotee", "bin", "audiotee")
    .replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
}

let child = null;

/**
 * Starts the tap. `onChunk` gets each piece of PCM (an even number of
 * bytes); `onEnd` once the helper stops for any reason.
 * @param {(chunk: Buffer) => void} onChunk
 * @param {(reason: string) => void} onEnd
 */
function startTap(onChunk, onEnd) {
  stopTap();
  const proc = spawn(binaryPath(), [
    "--sample-rate",
    String(SAMPLE_RATE),
    "--chunk-duration",
    "0.1",
  ]);
  child = proc;
  let carry = null;
  proc.stdout.on("data", (data) => {
    let bytes = carry ? Buffer.concat([carry, data]) : data;
    carry = null;
    if (bytes.length % 2) {
      carry = bytes.subarray(bytes.length - 1);
      bytes = bytes.subarray(0, bytes.length - 1);
    }
    if (bytes.length) onChunk(bytes);
  });
  // The helper reports problems as JSON lines on stderr.
  let lastError = "";
  proc.stderr.on("data", (data) => {
    for (const line of data.toString("utf8").split("\n")) {
      try {
        const message = JSON.parse(line);
        if (message?.message_type === "error")
          lastError = String(message.data?.message || "error");
      } catch {
        /* not a JSON line */
      }
    }
  });
  proc.on("error", (error) => {
    if (child === proc) child = null;
    onEnd(String(error?.message || error));
  });
  proc.on("exit", (code) => {
    if (child === proc) child = null;
    onEnd(code ? lastError || `exit ${code}` : "stopped");
  });
}

function stopTap() {
  const proc = child;
  child = null;
  if (!proc) return;
  proc.kill("SIGTERM");
  setTimeout(() => {
    if (proc.exitCode === null) proc.kill("SIGKILL");
  }, 3000).unref();
}

module.exports = { SAMPLE_RATE, tapSupported, startTap, stopTap };
