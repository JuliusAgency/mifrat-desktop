// Drags and clicks the floating button with real mouse events on a Mac and
// reports what happened, for each way of building its window
// (MIFRAT_BUBBLE_VARIANT, test branch only).
// Usage: node scripts/bubble-check.mjs <Electron binary> <mouse binary>
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [electron, mouse] = process.argv.slice(2);
const variants = (process.env.VARIANTS || "base,afm,afm-focus,afm-nopanel").split(",");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd) => {
  try {
    return execFileSync("sh", ["-c", cmd], { encoding: "utf8" }).trim();
  } catch (error) {
    return `ERR ${String(error.message).slice(0, 120)}`;
  }
};
const front = () => sh("lsappinfo info -only name $(lsappinfo front)");
const click = (steps) => execFileSync(mouse, [steps]);

async function evaluate(port, match, expression) {
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = pages.find((p) => p.url.includes(match));
  if (!page) return null;
  return new Promise((resolve) => {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    ws.onopen = () =>
      ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } }));
    ws.onmessage = (m) => {
      const data = JSON.parse(m.data);
      if (data.id === 1) {
        ws.close();
        resolve(data.result?.result?.value);
      }
    };
    ws.onerror = () => resolve(null);
  });
}

const results = [];
let port = 9300;
for (const variant of variants) {
  port += 1;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `bubble-${variant}-`));
  const log = path.join(dir, "overlay.log");
  fs.writeFileSync(log, "");
  const child = spawn(
    electron,
    [process.cwd(), `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(dir, "profile")}`, ...(process.env.FLAGS || "").split(" ").filter(Boolean)],
    { env: { ...process.env, MIFRAT_OVERLAY_LOG: log, MIFRAT_BUBBLE_VARIANT: variant }, stdio: "ignore" },
  );
  const lines = () => fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
  const windows = () => {
    const last = lines().reverse().find((l) => l.includes(" windows "));
    return last ? JSON.parse(last.slice(last.indexOf("[") )) : [];
  };
  const since = (mark) => lines().slice(mark).map((l) => l.replace(/^\d+ /, "")).filter((l) => !l.startsWith("windows"));
  const out = { variant };
  try {
    for (let i = 0; i < 40; i += 1) {
      await sleep(1500);
      const ok = await evaluate(port, "mifrat.com", "document.readyState").catch(() => null);
      if (ok === "complete") break;
    }
    await sleep(3000);
    // Another app in front, Mifrat's window behind it.
    sh("open -a TextEdit");
    await sleep(3500);
    out.frontBefore = front();
    let w = windows();
    const button = w.find((x) => x.window === "button");
    out.buttonShown = !!button?.shown;
    if (!button) throw new Error("no button window");
    const cx = button.bounds.x + button.bounds.width - 6 - 19;
    const cy = button.bounds.y + button.bounds.height / 2;
    sh(`screencapture -x ${path.join(process.env.SHOTS || dir, `${variant}-1-before.png`)}`);

    // 1. Drag the button 160 points up.
    let mark = lines().length;
    click(`move ${cx - 120} ${cy};sleep 200;glide ${cx} ${cy} 10;sleep 600;down;sleep 150;glide ${cx} ${cy - 160} 30;sleep 200;up;sleep 1200`);
    out.dragEvents = since(mark).join(" | ");
    w = windows();
    const moved = w.find((x) => x.window === "button");
    out.dragMovedBy = moved ? moved.bounds.y - button.bounds.y : "gone";
    out.buttonShownAfterDrag = !!moved?.shown;
    out.mainFrontAfterDrag = !!w.find((x) => x.window === "main")?.front;
    out.frontAfterDrag = front();
    sh(`screencapture -x ${path.join(process.env.SHOTS || dir, `${variant}-2-after-drag.png`)}`);

    // 2. Click the button: its actions open; click Transcribe.
    sh("open -a TextEdit");
    await sleep(2500);
    w = windows();
    const now = w.find((x) => x.window === "button");
    out.buttonShownBeforeClick = !!now?.shown;
    const bx = now.bounds.x + now.bounds.width - 6 - 19;
    const by = now.bounds.y + now.bounds.height / 2;
    mark = lines().length;
    click(`move ${bx - 120} ${by};sleep 200;glide ${bx} ${by} 10;sleep 600;down;sleep 80;up;sleep 700`);
    const pill = await evaluate(
      port,
      "bubble.html",
      `(() => { const p = document.getElementById("pill"); const r = document.getElementById("meetingBtn").getBoundingClientRect(); return JSON.stringify({ open: !p.classList.contains("hidden"), x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`,
    );
    out.pill = pill;
    const at = JSON.parse(pill || "{}");
    if (at.open) {
      click(`glide ${now.bounds.x + at.x} ${now.bounds.y + at.y} 12;sleep 400;down;sleep 80;up;sleep 2500`);
    }
    out.clickEvents = since(mark).join(" | ");
    w = windows();
    out.mainFrontAfterClick = !!w.find((x) => x.window === "main")?.front;
    out.buttonShownAfterClick = !!w.find((x) => x.window === "button")?.shown;
    out.frontAfterClick = front();
    sh(`screencapture -x ${path.join(process.env.SHOTS || dir, `${variant}-3-after-click.png`)}`);
  } catch (error) {
    out.error = String(error.message);
  }
  child.kill("SIGKILL");
  sh("pkill -f 'Electron Helper' || true");
  await sleep(2000);
  results.push(out);
  console.log(JSON.stringify(out, null, 2));
}
console.log("\nSUMMARY");
for (const r of results)
  console.log(
    `${r.variant}: drag moved ${r.dragMovedBy}, main in front after drag ${r.mainFrontAfterDrag} (${r.frontAfterDrag}); actions open ${r.pill}; main in front after click ${r.mainFrontAfterClick} (${r.frontAfterClick}); ${r.error || ""}`,
  );
