import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertCertifiedOllamaEndpoint,
  createOllamaProvider,
  isOllamaProviderError,
  runSelectedOllamaModelTest,
} from "./ollamaProvider";
import { DEFAULT_MODEL_SETTINGS } from "./localAi";

const encoder = new TextEncoder();

afterEach(() => {
  vi.unstubAllGlobals();
});

function streamFromChunks(chunks: string[], delayMs = 0): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const chunk of chunks) {
        if (delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

function jsonResponse(value: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(value), {
    headers: { "Content-Type": "application/json" },
    status: init?.status ?? 200,
  });
}

function streamResponse(chunks: string[], delayMs = 0): Response {
  return new Response(streamFromChunks(chunks, delayMs), {
    headers: { "Content-Type": "application/x-ndjson" },
  });
}

function createRequest(overrides: Partial<Parameters<ReturnType<typeof createOllamaProvider>["streamChat"]>[0]> = {}) {
  return {
    maxOutputTokens: 32,
    messages: [{ role: "user" as const, content: "hello" }],
    modelId: "qwen2.5-coder:3b",
    requestId: "request_test",
    temperature: 0,
    ...overrides,
  };
}

describe("Ollama provider", () => {
  it("accepts only loopback endpoints in certified mode", () => {
    expect(() => assertCertifiedOllamaEndpoint("http://127.0.0.1:11434")).not.toThrow();
    expect(() => assertCertifiedOllamaEndpoint("http://localhost:11434")).not.toThrow();
    expect(() => assertCertifiedOllamaEndpoint("http://[::1]:11434")).not.toThrow();
    expect(() => assertCertifiedOllamaEndpoint("http://192.168.1.10:11434")).toThrow(/localhost/i);
  });

  it("detects a healthy endpoint", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ version: "0.30.10" }));
    const provider = createOllamaProvider({ endpoint: "http://127.0.0.1:11434", fetchImpl });

    await expect(provider.checkHealth()).resolves.toMatchObject({
      state: "available",
      version: "0.30.10",
    });
  });

  it("lists installed models with stable ids", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        models: [
          {
            details: { family: "qwen2", parameter_size: "3B", quantization_level: "Q4" },
            digest: "abc",
            modified_at: "2026-07-03T00:00:00Z",
            name: "qwen2.5-coder:3b",
            size: 123,
          },
        ],
      }),
    );
    const provider = createOllamaProvider({ endpoint: "http://127.0.0.1:11434", fetchImpl });

    await expect(provider.listModels()).resolves.toEqual([
      expect.objectContaining({ id: "qwen2.5-coder:3b", sizeBytes: 123 }),
    ]);
  });

  it("returns an empty model list truthfully", async () => {
    const provider = createOllamaProvider({
      endpoint: "http://127.0.0.1:11434",
      fetchImpl: vi.fn(async () => jsonResponse({ models: [] })),
    });

    await expect(provider.listModels()).resolves.toEqual([]);
  });

  it("W2-06 selected-model test receives first token", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/tags")) {
        return jsonResponse({ models: [{ name: "qwen2.5-coder:3b" }] });
      }
      if (url.endsWith("/api/chat")) {
        return streamResponse([
          '{"message":{"content":"CLUEX_"},"done":false}\n',
          '{"message":{"content":"OLLAMA_OK"},"done":false}\n',
          '{"done":true}\n',
        ]);
      }
      return jsonResponse({ version: "0.30.10" });
    });
    vi.stubGlobal("fetch", fetchImpl);

    await expect(
      runSelectedOllamaModelTest({
        ...DEFAULT_MODEL_SETTINGS,
        endpointUrl: "http://127.0.0.1:11434",
        modelName: "qwen2.5-coder:3b",
      }),
    ).resolves.toBe("CLUEX_OLLAMA_OK");
  });

  it("streams multi-chunk content without duplication", async () => {
    const provider = createOllamaProvider({
      endpoint: "http://127.0.0.1:11434",
      fetchImpl: vi.fn(async () =>
        streamResponse([
          '{"message":{"content":"Hel"},"done":false}\n',
          '{"message":{"content":"lo"},"done":false}\n{"done":true}\n',
        ]),
      ),
    });
    const tokens: string[] = [];

    await provider.streamChat(createRequest(), (event) => {
      if (event.type === "content") tokens.push(event.content);
    });

    expect(tokens.join("")).toBe("Hello");
  });

  it("handles one event split across network chunks", async () => {
    const provider = createOllamaProvider({
      endpoint: "http://127.0.0.1:11434",
      fetchImpl: vi.fn(async () =>
        streamResponse([
          '{"message":{"content":"He',
          'llo"},"done":false}\n{"done":true}\n',
        ]),
      ),
    });
    const tokens: string[] = [];

    await provider.streamChat(createRequest(), (event) => {
      if (event.type === "content") tokens.push(event.content);
    });

    expect(tokens).toEqual(["Hello"]);
  });

  it("fails malformed stream data truthfully", async () => {
    const provider = createOllamaProvider({
      endpoint: "http://127.0.0.1:11434",
      fetchImpl: vi.fn(async () => streamResponse(["not json\n"])),
    });

    await expect(provider.streamChat(createRequest(), () => undefined)).rejects.toMatchObject({
      structured: expect.objectContaining({ code: "malformed_stream" }),
    });
  });

  it("fails connection loss when the stream ends before done", async () => {
    const provider = createOllamaProvider({
      endpoint: "http://127.0.0.1:11434",
      fetchImpl: vi.fn(async () => streamResponse(['{"message":{"content":"partial"},"done":false}\n'])),
    });

    await expect(provider.streamChat(createRequest(), () => undefined)).rejects.toMatchObject({
      structured: expect.objectContaining({ code: "connection_lost" }),
    });
  });

  it("distinguishes first-token timeout", async () => {
    const provider = createOllamaProvider({
      endpoint: "http://127.0.0.1:11434",
      fetchImpl: vi.fn(async () => streamResponse(['{"message":{"content":"late"},"done":false}\n{"done":true}\n'], 25)),
    });

    await expect(
      provider.streamChat(createRequest({ firstTokenTimeoutMs: 1, totalTimeoutMs: 500 }), () => undefined),
    ).rejects.toMatchObject({
      structured: expect.objectContaining({ code: "first_token_timeout" }),
    });
  });

  it("distinguishes total timeout after partial content", async () => {
    const provider = createOllamaProvider({
      endpoint: "http://127.0.0.1:11434",
      fetchImpl: vi.fn(async () =>
        streamResponse(['{"message":{"content":"partial"},"done":false}\n', '{"done":true}\n'], 25),
      ),
    });
    const tokens: string[] = [];

    await expect(
      provider.streamChat(
        createRequest({ firstTokenTimeoutMs: 100, totalTimeoutMs: 30 }),
        (event) => {
          if (event.type === "content") tokens.push(event.content);
        },
      ),
    ).rejects.toMatchObject({
      structured: expect.objectContaining({ code: "total_timeout" }),
    });
    expect(tokens).toEqual(["partial"]);
  });

  it("supports cancellation before first token", async () => {
    const controller = new AbortController();
    const provider = createOllamaProvider({
      endpoint: "http://127.0.0.1:11434",
      fetchImpl: vi.fn(async () => streamResponse(['{"message":{"content":"late"},"done":false}\n{"done":true}\n'], 25)),
    });
    controller.abort();

    await expect(provider.streamChat(createRequest(), () => undefined, controller.signal)).rejects.toMatchObject({
      structured: expect.objectContaining({ code: "cancelled" }),
    });
  });

  it("supports cancellation after partial content", async () => {
    const controller = new AbortController();
    const provider = createOllamaProvider({
      endpoint: "http://127.0.0.1:11434",
      fetchImpl: vi.fn(async () =>
        streamResponse(['{"message":{"content":"partial"},"done":false}\n', '{"message":{"content":"late"},"done":false}\n'], 25),
      ),
    });
    const tokens: string[] = [];

    await expect(
      provider.streamChat(createRequest(), (event) => {
        if (event.type === "content") {
          tokens.push(event.content);
          controller.abort();
        }
      }, controller.signal),
    ).rejects.toMatchObject({
      structured: expect.objectContaining({ code: "cancelled" }),
    });
    expect(tokens).toEqual(["partial"]);
  });

  it("maps context limit rejection", async () => {
    const provider = createOllamaProvider({
      endpoint: "http://127.0.0.1:11434",
      fetchImpl: vi.fn(async () => new Response("context length exceeded", { status: 400 })),
    });

    await expect(provider.streamChat(createRequest(), () => undefined)).rejects.toMatchObject({
      structured: expect.objectContaining({ code: "context_limit_exceeded" }),
    });
  });

  it("maps server errors", async () => {
    const provider = createOllamaProvider({
      endpoint: "http://127.0.0.1:11434",
      fetchImpl: vi.fn(async () => new Response("server unavailable", { status: 500 })),
    });

    try {
      await provider.streamChat(createRequest(), () => undefined);
      throw new Error("expected failure");
    } catch (caught) {
      expect(isOllamaProviderError(caught)).toBe(true);
      if (isOllamaProviderError(caught)) {
        expect(caught.structured.code).toBe("server_error");
      }
    }
  });
});
