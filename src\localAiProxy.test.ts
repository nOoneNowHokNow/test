import { beforeEach, describe, expect, it, vi } from "vitest";

const tauriBackend = vi.hoisted(() => ({
  isTauriRuntime: vi.fn(),
  localModelChatCompletion: vi.fn(),
  localModelHealthCheck: vi.fn(),
  listenToOllamaStream: vi.fn(),
  ollamaCancelRequest: vi.fn(),
  ollamaHealthCheck: vi.fn(),
  ollamaListModels: vi.fn(),
  ollamaStreamChat: vi.fn(),
}));

vi.mock("./tauriBackend", () => tauriBackend);

describe("local AI desktop proxy routing", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
    tauriBackend.isTauriRuntime.mockReset();
    tauriBackend.localModelChatCompletion.mockReset();
    tauriBackend.localModelHealthCheck.mockReset();
    tauriBackend.listenToOllamaStream.mockReset();
    tauriBackend.ollamaCancelRequest.mockReset();
    tauriBackend.ollamaHealthCheck.mockReset();
    tauriBackend.ollamaListModels.mockReset();
    tauriBackend.ollamaStreamChat.mockReset();
  });

  it("uses Tauri local model proxy in desktop runtime", async () => {
    const proxySettings = {
      runtime: "llama-cpp" as const,
      endpointUrl: "http://127.0.0.1:8080/v1/chat/completions",
      modelName: "local",
      contextSize: 4096,
      temperature: 0.2,
      maxOutputTokens: 1024,
      allowExternalEndpoint: false,
      accessProfileId: "approve_for_me" as const,
    };
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.localModelChatCompletion.mockResolvedValue({
      runtimePath: "tauri-proxy",
      providerKind: "llama-cpp",
      endpoint: "http://127.0.0.1:8080/v1/chat/completions",
      modelName: "local",
      content: "desktop answer",
      status: "ok",
      diagnostic: "ok",
    });
    const { getLocalAiRuntimePath, streamChatCompletion } = await import("./localAi");
    const tokens: string[] = [];

    await streamChatCompletion({
      settings: proxySettings,
      messages: [{ role: "user", content: "hello" }],
      onToken: (token) => tokens.push(token),
    });

    expect(getLocalAiRuntimePath()).toBe("tauri-proxy");
    expect(tokens).toEqual(["desktop answer"]);
    expect(tauriBackend.localModelChatCompletion).toHaveBeenCalledWith({
      settings: proxySettings,
      messages: [{ role: "user", content: "hello" }],
    });
  });

  it("keeps browser preview on fetch path and does not claim Tauri proxy", async () => {
    const browserSettings = {
      runtime: "openai-compatible" as const,
      endpointUrl: "http://127.0.0.1:8080/v1/chat/completions",
      modelName: "local",
      contextSize: 4096,
      temperature: 0.2,
      maxOutputTokens: 1024,
      allowExternalEndpoint: false,
      accessProfileId: "approve_for_me" as const,
    };
    tauriBackend.isTauriRuntime.mockReturnValue(false);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ choices: [{ message: { content: "browser answer" } }] }), {
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
    const { getLocalAiRuntimePath, streamChatCompletion } = await import("./localAi");
    const tokens: string[] = [];

    await streamChatCompletion({
      settings: browserSettings,
      messages: [{ role: "user", content: "hello" }],
      onToken: (token) => tokens.push(token),
    });

    expect(getLocalAiRuntimePath()).toBe("browser-fetch");
    expect(tokens).toEqual(["browser answer"]);
    expect(tauriBackend.localModelChatCompletion).not.toHaveBeenCalled();
  });

  it("blocks public endpoints by default before desktop proxy call", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    const { DEFAULT_MODEL_SETTINGS, streamChatCompletion } = await import("./localAi");

    await expect(
      streamChatCompletion({
        settings: {
          ...DEFAULT_MODEL_SETTINGS,
          runtime: "openai-compatible",
          endpointUrl: "http://api.example.com:80/v1/chat/completions",
          allowExternalEndpoint: false,
        },
        messages: [{ role: "user", content: "hello" }],
        onToken: () => undefined,
      }),
    ).rejects.toThrow(/external endpoints are blocked/i);
    expect(tauriBackend.localModelChatCompletion).not.toHaveBeenCalled();
  });

  it("allows localhost endpoints through policy", async () => {
    tauriBackend.isTauriRuntime.mockReturnValue(true);
    tauriBackend.localModelChatCompletion.mockResolvedValue({
      runtimePath: "tauri-proxy",
      providerKind: "llama-cpp",
      endpoint: "http://[::1]:8080/v1/chat/completions",
      modelName: "local",
      content: "ok",
      status: "ok",
      diagnostic: "ok",
    });
    const { DEFAULT_MODEL_SETTINGS, isLocalEndpoint, streamChatCompletion } = await import(
      "./localAi"
    );

    expect(isLocalEndpoint("http://[::1]:8080/v1/chat/completions")).toBe(true);
    await streamChatCompletion({
      settings: {
        ...DEFAULT_MODEL_SETTINGS,
        runtime: "llama-cpp",
        endpointUrl: "http://[::1]:8080/v1/chat/completions",
      },
      messages: [{ role: "user", content: "hello" }],
      onToken: () => undefined,
    });

    expect(tauriBackend.localModelChatCompletion).toHaveBeenCalledTimes(1);
  });
});
