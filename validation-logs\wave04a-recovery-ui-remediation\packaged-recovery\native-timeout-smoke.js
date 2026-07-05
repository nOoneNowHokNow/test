(async () => {
  const started = Date.now();
  const result = await window.__TAURI_INTERNALS__.invoke("ollama_stream_chat", {
    request: {
      endpointUrl: "http://127.0.0.1:11434",
      modelName: "qwen2.5:1.5b",
      messages: [
        { role: "system", content: "You are a slow test model." },
        { role: "user", content: "Write a very long detailed implementation plan and do not stop early." }
      ],
      temperature: 0.1,
      maxOutputTokens: 8192,
      requestId: `native_timeout_smoke_${Date.now()}`,
      totalTimeoutMs: 5000
    }
  });
  return { elapsedMs: Date.now() - started, result };
})()
