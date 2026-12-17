// Drags and clicks the floating button with real mouse events on a Mac, with
// Mifrat's window behind another app and then closed to the menu bar, and
// reports whether Mifrat's window came up.
// Usage: node scripts/bubble-check.mjs <Electron binary> <mouse binary>
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [electron, mouse] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd) => {
  try {
    return execFileSync("sh", ["-c", cmd], { encoding: "utf8", timeout: 20000 }).trim();
  } catch (error) {
    return `ERR ${String(error.message).slice(0, 120)}`;
  }
};
const front = () => sh("lsappinfo info -only name $(lsappinfo front)");
const click = (steps) => execFileSync(mouse, [steps], { timeout: 30000 });
const port = 9311;

async function evaluate(match, expression) {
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
    setTimeout(() => resolve(null), 6000);
  });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bubble-"));
const log = path.join(dir, "overlay.log");
fs.writeFileSync(log, "");
const child = spawn(electron, [process.cwd(), `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(dir, "profile")}`], {
  env: { ...process.env, MIFRAT_OVERLAY_LOG: log },
  stdio: "ignore",
});
const lines = () => fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
const windows = () => {
  const last = lines().reverse().find((l) => l.includes(" windows "));
  return last ? JSON.parse(last.slice(last.indexOf("["))) : [];
};
const since = (mark) => lines().slice(mark).map((l) => l.replace(/^\d+ /, "")).filter((l) => !l.startsWith("windows"));
const main = () => windows().find((x) => x.window === "main") || {};
const shots = process.env.SHOTS || dir;
const results = [];

async function scenario(name) {
  const out = { name };
  sh("open -a TextEdit");
  await sleep(3000);
  out.mainShownBefore = !!main().shown;
  let button = windows().find((x) => x.window === "button");
  out.buttonShown = !!button?.shown;
  const side = await evaluate("bubble.html", `document.body.classList.contains("left") ? "left" : "right"`);
  const cx = (b) => (side === "left" ? b.x + 25 : b.x + b.width - 25);
  const cy = (b) => b.y + b.height / 2;
  sh(`screencapture -x ${path.join(shots, `${name}-1-before.png`)}`);

  // Drag 150 points up and 200 to the left.
  let mark = lines().length;
  let x = cx(button.bounds);
  let y = cy(button.bounds);
  click(`move ${x - 150} ${y};sleep 200;glide ${x} ${y} 10;sleep 700;down;sleep 150;glide ${x - 200} ${y - 150} 30;sleep 200;up;sleep 1500`);
  out.dragEvents = since(mark).join(" | ");
  const moved = windows().find((w) => w.window === "button");
  out.dragMoved = moved ? `${cx(moved.bounds) - x},${cy(moved.bounds) - y}` : "gone";
  out.mainShownAfterDrag = !!main().shown;
  out.mainFrontAfterDrag = !!main().front;
  out.mainFocusableDuringDrag = lines().slice(mark).filter((l) => l.includes(" windows ")).some((l) => /"window":"main"[^}]*"focusable":false/.test(l));
  click("move 300 700;sleep 1000");
  out.mainFocusableAfterDragLeave = main().focusable;
  out.frontAfterDrag = front();
  sh(`screencapture -x ${path.join(shots, `${name}-2-after-drag.png`)}`);

  // Click the button (menu), then Ask Julius is skipped (it opens a window by design): click Transcribe.
  sh("open -a TextEdit");
  await sleep(2500);
  button = windows().find((w) => w.window === "button");
  x = cx(button.bounds);
  y = cy(button.bounds);
  mark = lines().length;
  click(`move ${x - 150} ${y + 120};sleep 200;glide ${x} ${y} 10;sleep 700;down;sleep 80;up;sleep 800`);
  out.afterButtonClick = { events: since(mark).join(" | "), mainShown: !!main().shown, mainFront: !!main().front, mainFocusableWhilePointerOn: main().focusable, front: front() };
  const menu = await evaluate(
    "bubble.html",
    `(() => { const m = document.getElementById("menu"); const r = document.getElementById("openBtn").getBoundingClientRect(); return JSON.stringify({ open: !m.classList.contains("hidden"), x: r.x + r.width / 2, y: r.y + r.height / 2 }); })()`,
  );
  out.menu = menu;
  const at = JSON.parse(menu || "{}");
  if (at.open) click(`glide ${button.bounds.x + at.x} ${button.bounds.y + at.y} 12;sleep 400;down;sleep 80;up;sleep 3000`);
  out.clickEvents = since(mark).join(" | ");
  out.mainShownAfterClick = !!main().shown;
  out.mainFrontAfterClick = !!main().front;
  out.frontAfterClick = front();
  out.mainFocusableAfterOpen = main().focusable;
  click("move 300 700;sleep 1200");
  out.mainFocusableAfterLeave = main().focusable;
  sh(`screencapture -x ${path.join(shots, `${name}-3-after-click.png`)}`);
  results.push(out);
  console.log(JSON.stringify(out, null, 2));
}

try {
  for (let i = 0; i < 40; i += 1) {
    await sleep(1500);
    const ok = await evaluate("mifrat.com", "document.readyState").catch(() => null);
    if (ok === "complete") break;
  }
  await sleep(4000);
  // Closed to the menu bar: the red button hides the window. (Transcribe,
  // signed out, opens Mifrat by design 15 s later, so this case runs alone.)
  await scenario("behind");
} catch (error) {
  console.log("ERROR", error.message);
}
child.kill("SIGKILL");
setTimeout(() => process.exit(0), 3000).unref();
console.log("\nSUMMARY");
for (const r of results)
  console.log(
    `${r.name}: drag moved ${r.dragMoved} [${r.dragEvents}], main shown after drag ${r.mainShownAfterDrag}; menu ${r.menu}; click events [${r.clickEvents}]; main shown after click ${r.mainShownAfterClick} front ${r.mainFrontAfterClick} (${r.frontAfterClick})`,
  );
