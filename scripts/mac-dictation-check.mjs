// The dictation path on a Mac runner (.github/workflows/mac-dictation.yml):
// the app is running with --remote-debugging-port=<port>. The runner is not
// signed in, so this stands in for the page's part (the microphone and the
// transcription): it answers the app's dictation commands like the page does
// (listening, then the text). Fn itself is pressed by the workflow; what the
// app pastes is read back from TextEdit there.
//
//   node scripts/mac-dictation-check.mjs <port>
const port = Number(process.argv[2] || 9222);
const TEXT = "Hello from the Mac dictation check";

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === "page" && t.url.startsWith("https://mifrat.com"));
if (!page) throw new Error("no mifrat.com page");
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = reject;
});
let seq = 0;
const send = (method, params) =>
  new Promise((resolve) => {
    const id = ++seq;
    const onMessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.id !== id) return;
      socket.removeEventListener("message", onMessage);
      resolve(data.result);
    };
    socket.addEventListener("message", onMessage);
    socket.send(JSON.stringify({ id, method, params }));
  });

const answer = `
  window.__dictation = [];
  window.addEventListener("mifrat-desktop-command", (event) => {
    const d = event.detail || {};
    if (d.type !== "dictation") return;
    window.__dictation.push(d.action);
    const bridge = window.mifratDesktop;
    if (d.action === "start") {
      let level = 0;
      window.__voice = setInterval(() => {
        level = (level + 0.17) % 1;
        bridge.dictationState({ id: d.id, phase: "listening", level: 0.2 + level * 0.6 });
      }, 60);
    }
    if (d.action === "stop") {
      clearInterval(window.__voice);
      bridge.dictationState({ id: d.id, phase: "working" });
      setTimeout(() => bridge.dictationState({ id: d.id, phase: "done", text: ${JSON.stringify(TEXT)} }), 700);
    }
  });
  typeof window.mifratDesktop?.dictationState;
`;
const result = await send("Runtime.evaluate", { expression: answer, returnByValue: true });
console.log("bridge dictationState:", result?.result?.value);
// The workflow presses Fn now; report what the page was asked.
await new Promise((resolve) => setTimeout(resolve, 12_000));
const asked = await send("Runtime.evaluate", { expression: "JSON.stringify(window.__dictation)", returnByValue: true });
console.log("commands the page got:", asked?.result?.value);
socket.close();
