const fs = require("node:fs");
const http = require("node:http");
const WebSocket = require("ws");

const [, , portArg, scriptPath, outputPath, timeoutArg] = process.argv;
const port = Number(portArg);
const timeoutMs = Number(timeoutArg || 300000);

if (!port || !scriptPath || !outputPath) {
  console.error("Usage: node run-packaged-script.cjs <port> <scriptPath> <outputPath> [timeoutMs]");
  process.exit(2);
}

function requestJson(pathname) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port, path: pathname, timeout: 5000 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error(`Timed out reading ${pathname}`));
    });
  });
}

async function main() {
  const targets = await requestJson("/json/list");
  const target = targets.find((item) => item.type === "page" && item.webSocketDebuggerUrl) ?? targets[0];
  if (!target?.webSocketDebuggerUrl) {
    throw new Error("No debuggable WebView target found.");
  }

  const source = fs.readFileSync(scriptPath, "utf8");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 1;
  const timer = setTimeout(() => {
    ws.close();
    throw new Error(`Runtime.evaluate timed out after ${timeoutMs}ms`);
  }, timeoutMs);

  ws.on("message", (data) => {
    const message = JSON.parse(data.toString());
    const pendingRequest = pending.get(message.id);
    if (!pendingRequest) return;
    pending.delete(message.id);
    if (message.error) pendingRequest.reject(new Error(JSON.stringify(message.error)));
    else pendingRequest.resolve(message.result);
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  await send("Runtime.enable");
  const result = await send("Runtime.evaluate", {
    expression: source,
    awaitPromise: true,
    returnByValue: true,
  });
  clearTimeout(timer);
  ws.close();

  if (result.exceptionDetails) {
    throw new Error(JSON.stringify(result.exceptionDetails, null, 2));
  }
  fs.writeFileSync(outputPath, JSON.stringify(result.result?.value ?? result.result, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
