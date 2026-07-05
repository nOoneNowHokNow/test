import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MODEL_SETTINGS, loadModelSettings, saveModelSettings } from "./localAi";
import { OllamaChatController } from "./ollamaChatController";
import {
  createOllamaError,
  type OllamaChatRequest,
  type OllamaModelCapabilities,
  type OllamaModelMetadata,
  type OllamaProvider,
  type OllamaStreamEvent,
} from "./ollamaProvider";

const selectedModel = "qwen2.5-coder:3b";
const installedModels: OllamaModelMetadata[] = [{ id: selectedModel, name: selectedModel }];
const settings = {
  ...DEFAULT_MODEL_SETTINGS,
  contextSize: 8192,
  endpointUrl: "http://127.0.0.1:11434",
  maxOutputTokens: 64,
  modelName: selectedModel,
};

type StreamHandler = (
  request: OllamaChatRequest,
  onEvent: (event: OllamaStreamEvent) => void,
  signal?: AbortSignal,
) => Promise<void>;

afterEach(() => {
  vi.unstubAllGlobals();
});

function createProvider(input: {
  listModels?: () => Promise<OllamaModelMetadata[]>;
  streamChat?: StreamHandler;
} = {}): OllamaProvider {
  return {
    async checkHealth() {
      return { endpoint: "http://127.0.0.1:11434", state: "available", version: "0.30.10" };
    },
    getModelCapabilities(modelId: string): OllamaModelCapabilities {
      return {
        chat: "supported",
        contextLength: { known: false },
        modelId,
        streaming: "supported",
        structuredOutput: "unknown",
        tools: "unknown",
      };
    },
    listModels: vi.fn(input.listModels ?? (async () => installedModels)),
    streamChat: vi.fn(
      input.streamChat ??
        (async (request, onEvent) => {
          onEvent({ content: "Hel", requestId: request.requestId, type: "content" });
          onEvent({ content: "lo", requestId: request.requestId, type: "content" });
          onEvent({ requestId: request.requestId, totalDurationMs: 25, type: "done" });
        }),
    ),
  };
}

function submitInput(overrides: Partial<Parameters<OllamaChatController["submit"]>[0]> = {}) {
  return {
    messages: [{ role: "user" as const, content: "hello" }],
    onToken: vi.fn(),
    settings,
    ...overrides,
  };
}

function createMemoryLocalStorage() {
  const store = new Map<string, string>();
  return {
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    removeItem: (key: string) => store.delete(key),
    setItem: (key: string, value: string) => store.set(key, value),
  };
}

function createAbortableProvider(eventsBeforeAbort: OllamaStreamEvent[] = []) {
  return createProvider({
    streamChat: async (_request, onEvent, signal) =>
      new Promise<void>((_resolve, reject) => {
        for (const event of eventsBeforeAbort) {
          onEvent(event);
        }
        if (signal?.aborted) {
          reject(
            createOllamaError("cancelled", {
              diagnosticSummary: "Request was cancelled.",
              retryable: false,
            }),
          );
          return;
        }
        signal?.addEventListener(
          "abort",
          () =>
            reject(
              createOllamaError("cancelled", {
                diagnosticSummary: "Request was cancelled.",
                retryable: false,
              }),
            ),
          { once: true },
        );
      }),
  });
}

describe("Ollama chat controller", () => {
  it("W2-04 model selection persists through local settings storage", () => {
    vi.stubGlobal("window", {
      localStorage: createMemoryLocalStorage(),
    });

    saveModelSettings({ ...settings, modelName: selectedModel });

    expect(loadModelSettings().modelName).toBe(selectedModel);
    expect(loadModelSettings().endpointUrl).toBe("http://127.0.0.1:11434");
  });

  it("W2-05 missing saved model fails safely", async () => {
    const provider = createProvider({ listModels: async () => [{ id: "other:latest", name: "other:latest" }] });
    const controller = new OllamaChatController({ createProvider: () => provider });

    const result = await controller.submit(submitInput());

    expect(result.diagnostics.outcome).toBe("failed");
    expect(result.error?.code).toBe("model_not_found");
    expect(provider.streamChat).not.toHaveBeenCalled();
  });

  it("W2-03 no installed models fail truthfully before generation", async () => {
    const provider = createProvider({ listModels: async () => [] });
    const controller = new OllamaChatController({ createProvider: () => provider });

    const result = await controller.submit(submitInput());

    expect(result.diagnostics.outcome).toBe("failed");
    expect(result.error?.code).toBe("no_models_installed");
    expect(provider.streamChat).not.toHaveBeenCalled();
  });

  it("W2-07 production controller streams chunks without duplication", async () => {
    const controller = new OllamaChatController({ createProvider: () => createProvider() });
    const tokens: string[] = [];

    const result = await controller.submit(submitInput({ onToken: (token) => tokens.push(token) }));

    expect(tokens.join("")).toBe("Hello");
    expect(result.assistantContent).toBe("Hello");
    expect(result.diagnostics.outcome).toBe("completed");
  });

  it("W2-08 final response is finalized once", async () => {
    const controller = new OllamaChatController({ createProvider: () => createProvider() });
    const finalResults: string[] = [];

    const result = await controller.submit(
      submitInput({
        onFinal: (terminal) => {
          finalResults.push(terminal.assistantContent);
        },
      }),
    );

    expect(result.diagnostics.outcome).toBe("completed");
    expect(finalResults).toEqual(["Hello"]);
  });

  it("W2-09 cancellation before first token works", async () => {
    const controller = new OllamaChatController({ createProvider: () => createAbortableProvider() });
    const request = controller.submit(submitInput());
    await Promise.resolve();
    await Promise.resolve();

    expect(controller.cancelActiveRequest()).toBe(true);
    const result = await request;

    expect(result.diagnostics.outcome).toBe("cancelled");
    expect(result.assistantContent).toBe("");
    expect(controller.hasActiveRequest()).toBe(false);
  });

  it("W2-10 cancellation after partial response works and duplicate cancel is idempotent", async () => {
    const controller = new OllamaChatController({
      createProvider: () =>
        createAbortableProvider([{ content: "partial", requestId: "ignored_by_test", type: "content" }]),
    });
    const tokens: string[] = [];

    const result = await controller.submit(
      submitInput({
        onToken: (token) => {
          tokens.push(token);
          expect(controller.cancelActiveRequest()).toBe(true);
          expect(controller.cancelActiveRequest()).toBe(true);
        },
      }),
    );

    expect(tokens).toEqual(["partial"]);
    expect(result.assistantContent).toBe("partial");
    expect(result.diagnostics.outcome).toBe("cancelled");
    expect(controller.cancelActiveRequest()).toBe(false);
  });

  it("W2-11 late chunks cannot mutate cancelled state", async () => {
    let lateEvent: (() => void) | undefined;
    const controller = new OllamaChatController({
      createProvider: () =>
        createProvider({
          streamChat: async (request, onEvent, signal) =>
            new Promise<void>((_resolve, reject) => {
              onEvent({ content: "partial", requestId: request.requestId, type: "content" });
              lateEvent = () =>
                onEvent({ content: "late", requestId: request.requestId, type: "content" });
              if (signal?.aborted) {
                reject(
                  createOllamaError("cancelled", {
                    diagnosticSummary: "Request was cancelled.",
                    requestId: request.requestId,
                    retryable: false,
                  }),
                );
                return;
              }
              signal?.addEventListener(
                "abort",
                () =>
                  reject(
                    createOllamaError("cancelled", {
                      diagnosticSummary: "Request was cancelled.",
                      requestId: request.requestId,
                      retryable: false,
                    }),
                  ),
                { once: true },
              );
            }),
        }),
    });
    const tokens: string[] = [];

    const result = await controller.submit(
      submitInput({
        onToken: (token) => {
          tokens.push(token);
          controller.cancelActiveRequest();
        },
      }),
    );
    lateEvent?.();

    expect(result.diagnostics.outcome).toBe("cancelled");
    expect(tokens).toEqual(["partial"]);
    expect(result.assistantContent).toBe("partial");
  });

  it("W2-12 first-token timeout is distinct", async () => {
    const controller = new OllamaChatController({
      createProvider: () =>
        createProvider({
          streamChat: async (request) => {
            throw createOllamaError("first_token_timeout", {
              diagnosticSummary: "No first token.",
              requestId: request.requestId,
              retryable: true,
            });
          },
        }),
    });

    const result = await controller.submit(submitInput());

    expect(result.diagnostics.outcome).toBe("first_token_timeout");
    expect(result.error?.code).toBe("first_token_timeout");
  });

  it("W2-13 total timeout is distinct after partial content", async () => {
    const controller = new OllamaChatController({
      createProvider: () =>
        createProvider({
          streamChat: async (request, onEvent) => {
            onEvent({ content: "partial", requestId: request.requestId, type: "content" });
            throw createOllamaError("total_timeout", {
              diagnosticSummary: "Total timeout.",
              requestId: request.requestId,
              retryable: true,
            });
          },
        }),
    });

    const result = await controller.submit(submitInput());

    expect(result.assistantContent).toBe("partial");
    expect(result.diagnostics.outcome).toBe("total_timeout");
    expect(result.error?.code).toBe("total_timeout");
  });

  it("W2-16 context-limit failure is truthful before provider request", async () => {
    const provider = createProvider();
    const controller = new OllamaChatController({ createProvider: () => provider });

    const result = await controller.submit(
      submitInput({
        messages: [{ role: "user", content: "x".repeat(100) }],
        settings: { ...settings, contextSize: 8, maxOutputTokens: 64 },
      }),
    );

    expect(result.error?.code).toBe("context_limit_exceeded");
    expect(provider.streamChat).not.toHaveBeenCalled();
  });

  it("W2-17 one active request is enforced", async () => {
    const controller = new OllamaChatController({ createProvider: () => createAbortableProvider() });
    const activeRequest = controller.submit(submitInput());
    await Promise.resolve();
    await Promise.resolve();

    await expect(controller.submit(submitInput())).rejects.toMatchObject({
      structured: expect.objectContaining({ code: "request_rejected" }),
    });
    controller.cancelActiveRequest();
    await activeRequest;
  });

  it("W2-19 diagnostics are sanitized and persistence failure is terminal", async () => {
    const controller = new OllamaChatController({ createProvider: () => createProvider() });

    const result = await controller.submit(
      submitInput({
        onDiagnostic: () => {
          throw new Error("sqlite write failed");
        },
      }),
    );

    expect(result.diagnostics.outcome).toBe("failed");
    expect(result.error?.code).toBe("durable_persistence_error");
    expect(JSON.stringify(result.diagnostics)).not.toContain("hello");
  });
});
