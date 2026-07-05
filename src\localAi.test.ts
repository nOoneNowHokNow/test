import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_MODEL_SETTINGS, streamChatCompletion } from "./localAi";

const encoder = new TextEncoder();
const openAiCompatibleSettings = {
  ...DEFAULT_MODEL_SETTINGS,
  runtime: "openai-compatible" as const,
  endpointUrl: "http://127.0.0.1:8080/v1/chat/completions",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("local AI streaming", () => {
  it("parses SSE responses when content type is text/event-stream", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            [
              'data: {"choices":[{"delta":{"content":"Hel"}}]}',
              'data: {"choices":[{"delta":{"content":"lo"}}]}',
              "data: [DONE]",
              "",
            ].join("\n"),
          ),
        );
        controller.close();
      },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8" } })),
    );
    const tokens: string[] = [];

    await streamChatCompletion({
      settings: openAiCompatibleSettings,
      messages: [{ role: "user", content: "hello" }],
      onToken: (token) => tokens.push(token),
    });

    expect(tokens.join("")).toBe("Hello");
  });

  it("falls back to normal JSON when a runtime ignores stream=true", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ choices: [{ message: { content: "Normal JSON" } }] }), {
            headers: { "Content-Type": "application/json; charset=utf-8" },
          }),
      ),
    );
    const tokens: string[] = [];

    await streamChatCompletion({
      settings: openAiCompatibleSettings,
      messages: [{ role: "user", content: "hello" }],
      onToken: (token) => tokens.push(token),
    });

    expect(tokens).toEqual(["Normal JSON"]);
  });

  it("throws a clear error when non-stream JSON has no assistant content", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ choices: [{ message: {} }] }), {
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );

    await expect(
      streamChatCompletion({
        settings: openAiCompatibleSettings,
        messages: [{ role: "user", content: "hello" }],
        onToken: () => undefined,
      }),
    ).rejects.toThrow(/assistant content/i);
  });
});
