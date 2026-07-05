const fs = require("fs");

async function main() {
  const port = Number(process.env.CDP_PORT || 9333);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const target = (Array.isArray(targets) ? targets : targets.value).find((item) => item.type === "page");
  if (!target) throw new Error("No CDP page target found.");
  const WebSocket = require("ws");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.on("message", (raw) => {
    const msg = JSON.parse(String(raw));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  });
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  function send(method, params = {}) {
    const callId = ++id;
    ws.send(JSON.stringify({ id: callId, method, params }));
    return new Promise((resolve, reject) => pending.set(callId, { resolve, reject }));
  }
  async function evaluate(expression, awaitPromise = true) {
    const result = await send("Runtime.evaluate", {
      expression,
      awaitPromise,
      returnByValue: true,
      timeout: 300000,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || JSON.stringify(result.exceptionDetails));
    }
    return result.result?.value;
  }
  await send("Runtime.enable");
  const command = process.argv[2] || "inspect";
  if (command === "inspect") {
    const value = await evaluate(`(() => ({
      href: location.href,
      title: document.title,
      text: document.body.innerText.slice(0, 5000),
      tauriKeys: Object.keys(window.__TAURI__ || {}),
      tauriInternals: Object.keys(window.__TAURI_INTERNALS__ || {}),
      localStorage: Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)])),
      buttons: Array.from(document.querySelectorAll('button')).map((button, index) => ({ index, text: button.innerText, disabled: button.disabled })).slice(0, 100),
      textareas: Array.from(document.querySelectorAll('textarea')).map((textarea, index) => ({ index, value: textarea.value, placeholder: textarea.placeholder })).slice(0, 20),
    }))()`);
    fs.writeFileSync(process.argv[3] || "cdp-inspect.json", JSON.stringify(value, null, 2));
  } else if (command === "eval") {
    const expression = fs.readFileSync(process.argv[3], "utf8");
    const value = await evaluate(expression, true);
    fs.writeFileSync(process.argv[4] || "cdp-eval-result.json", JSON.stringify(value, null, 2));
  }
  ws.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
