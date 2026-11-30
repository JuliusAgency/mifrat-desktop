// mac-smoke: checks, through the app's debugging port, that the page on
// mifrat.com got the desktop bridge (preload.js) and that it answers.
// Usage: node scripts/smoke-bridge.mjs [port]
const port = process.argv[2] || "9222";
const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = pages.find((p) => p.type === "page" && p.url.startsWith("https://mifrat.com"));
if (!page) throw new Error("no mifrat.com page");
const value = await new Promise((resolve, reject) => {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  ws.onopen = () =>
    ws.send(JSON.stringify({
      id: 1,
      method: "Runtime.evaluate",
      params: {
        expression: `(async () => { const b = window.mifratDesktop; if (!b) return "missing"; b.setBadge(2); b.setBadge(0); return JSON.stringify({ keys: Object.keys(b), version: b.version, folder: await b.localFolder("smoke") }); })()`,
        awaitPromise: true,
        returnByValue: true,
      },
    }));
  ws.onmessage = (m) => {
    const data = JSON.parse(m.data);
    if (data.id === 1) { ws.close(); resolve(data.result?.result?.value); }
  };
  ws.onerror = reject;
});
console.log("bridge:", value);
const bridge = JSON.parse(value === "missing" ? "{}" : value);
for (const key of ["setBadge", "notify", "runLocal", "localFolder"])
  if (!bridge.keys?.includes(key)) throw new Error(`bridge lacks ${key}`);
