import { beforeEach, describe, expect, it, vi } from "vitest";

const tauriBackend = vi.hoisted(() => ({
  isTauriRuntime: vi.fn(),
  listenToOllamaStream: vi.fn(),
  ollamaCancelRequest: vi.fn(),
  ollamaHealthCheck: vi.fn(),
  ollamaListModels: vi.fn(),
  ollamaStreamChat: vi.fn(),
}));

vi.mock("./tauriBackend", () => tauriBackend);

const settings = {
  accessProfileId: "approve_for_me" as const,
  allowExternalEndpoint: false,
  contextSize: 8192,
  endpointUrl: "http://127.0.0.1:11434",
  maxOutputTokens: 64,
  modelName: "qwen2.5-coder:3b",
  runtime: "ollama" as const,
  temperature: 0.2,
};

describe("runtime Ollama provider", () => {
  beforeEach(() => {
    vi.resetModules();
    tauriBackend.isTauriRuntime.mockReset();
    tauriBackend.listenToOllamaStream.mockReset();
    tauriBackend.ollamaCancelRequest.mockReset();
    tauriBackend.ollamaHealthCheck.mockReset();
    tauriBackend.ollamaListModels.mockReset();
    tauriBackend.ollamaStreamChat.mockReset();
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.ollamaCancelRequest.mockResolvedValue(true);
  });

  it("maps native listener setup rejection into a structured provider error", async () => {
    tauriBackend.listenToOllamaStream.mockRejectedValue("event listen denied");
    const { createRuntimeOllamaProvider } = await import("./ollamaRuntimeProvider");
    const provider = createRuntimeOllamaProvider(settings);

    await expect(
      provider.streamChat(
        {
          maxOutputTokens: 16,
          messages: [{ role: "user", content: "hello" }],
          modelId: settings.modelName,
          requestId: "w2_listener_rejection",
          temperature: 0,
        },
        () => undefined,
      ),
    ).rejects.toMatchObject({
      structured: expect.objectContaining({
        code: "connection_lost",
        diagnosticSummary: "event listen denied",
      }),
    });
  });

  it("streams native content events and terminal metadata through the provider contract", async () => {
    let nativeHandler:
      | ((event: {
          content?: string;
          eventType: "content" | "error";
          requestId: string;
        }) => void)
      | undefined;
    tauriBackend.listenToOllamaStream.mockImplementation(async (handler) => {
      nativeHandler = handler;
      return vi.fn();
    });
    tauriBackend.ollamaStreamChat.mockImplementation(async (request) => {
      nativeHandler?.({
        content: "CLUEX",
        eventType: "content",
        requestId: request.requestId,
      });
      nativeHandler?.({
        content: "_OK",
        eventType: "content",
        requestId: request.requestId,
      });
      return {
        firstTokenLatencyMs: 12,
        outcome: "completed",
        requestId: request.requestId,
        totalDurationMs: 34,
      };
    });
    const { createRuntimeOllamaProvider } = await import("./ollamaRuntimeProvider");
    const provider = createRuntimeOllamaProvider(settings);
    const events: string[] = [];

    await provider.streamChat(
      {
        maxOutputTokens: 16,
        messages: [{ role: "user", content: "hello" }],
        modelId: settings.modelName,
        requestId: "w2_native_success",
        temperature: 0,
      },
      (event) => {
        events.push(event.type === "content" ? event.content : `done:${event.totalDurationMs}`);
      },
    );

    expect(events).toEqual(["CLUEX", "_OK", "done:34"]);
  });

  it("rejects immediately when aborting a native stream that does not settle", async () => {
    vi.useFakeTimers();
    tauriBackend.listenToOllamaStream.mockResolvedValue(vi.fn());
    tauriBackend.ollamaStreamChat.mockImplementation(async () => new Promise(() => undefined));
    const { createRuntimeOllamaProvider } = await import("./ollamaRuntimeProvider");
    const provider = createRuntimeOllamaProvider(settings);
    const controller = new AbortController();

    const stream = provider.streamChat(
      {
        maxOutputTokens: 16,
        messages: [{ role: "user", content: "hello" }],
        modelId: settings.modelName,
        requestId: "w4a_native_abort_hang",
        temperature: 0,
      },
      () => undefined,
      controller.signal,
    );

    await vi.runOnlyPendingTimersAsync();
    controller.abort();

    await expect(stream).rejects.toMatchObject({
      structured: expect.objectContaining({
        code: "cancelled",
        requestId: "w4a_native_abort_hang",
      }),
    });
    expect(tauriBackend.ollamaCancelRequest).toHaveBeenCalledWith("w4a_native_abort_hang");
    vi.useRealTimers();
  });
});
