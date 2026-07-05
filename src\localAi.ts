import type { LocalModelSettings } from "./types";
import { isTauriRuntime, localModelChatCompletion, localModelHealthCheck } from "./tauriBackend";
import {
  checkOllamaHealth,
  createOllamaProvider,
  getOllamaEndpointFromSettings,
  listOllamaModels,
  runSelectedOllamaModelTest,
  isOllamaProviderError,
  type OllamaHealthResult,
  type OllamaModelMetadata,
} from "./ollamaProvider";
import { createRuntimeOllamaProvider } from "./ollamaRuntimeProvider";

export const DEFAULT_MODEL_SETTINGS: LocalModelSettings = {
  runtime: "ollama",
  endpointUrl: "http://127.0.0.1:11434",
  modelName: "qwen2.5-coder:3b",
  roleModelNames: {
    router: "qwen2.5:1.5b",
    requirement_reasoner: "deepseek-r1:1.5b",
    planner: "qwen2.5:3b",
    coder: "qwen2.5-coder:3b",
    test_analyzer: "qwen2.5-coder:3b",
    reviewer: "qwen2.5-coder:7b",
    summary: "qwen2.5:3b",
  },
  qualityPipelineEnabled: true,
  contextSize: 8192,
  temperature: 0.2,
  maxOutputTokens: 2048,
  allowExternalEndpoint: false,
  accessProfileId: "approve_for_me",
};

const SETTINGS_KEY = "cluex.localModelSettings.v1";
const LEGACY_DEFAULT_ENDPOINT = "http://127.0.0.1:8080/v1/chat/completions";
const LEGACY_DEFAULT_MODEL = "qwen3-4b-q4";
const OLLAMA_BROWSER_PROXY_ENDPOINT = "/local-ai/ollama/v1/chat/completions";

type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

type StreamChatOptions = {
  settings: LocalModelSettings;
  messages: ChatMessage[];
  onToken: (token: string) => void;
  onFirstToken?: (latencyMs: number) => void;
  signal?: AbortSignal;
};

export function loadModelSettings(): LocalModelSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      return DEFAULT_MODEL_SETTINGS;
    }

    const parsed = normalizeSettings({ ...DEFAULT_MODEL_SETTINGS, ...JSON.parse(raw) });
    return shouldUpgradeLegacyDefaultSettings(parsed) ? DEFAULT_MODEL_SETTINGS : parsed;
  } catch {
    return DEFAULT_MODEL_SETTINGS;
  }
}

export function saveModelSettings(settings: LocalModelSettings) {
  window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(settings)));
}

export function normalizeSettings(settings: LocalModelSettings): LocalModelSettings {
  return {
    ...settings,
    endpointUrl: settings.endpointUrl.trim(),
    modelName: settings.modelName.trim() || DEFAULT_MODEL_SETTINGS.modelName,
    roleModelNames: normalizeRoleModelNames(settings.roleModelNames, settings.modelName),
    roleProfiles: normalizeRoleProfiles(settings.roleProfiles, settings),
    qualityPipelineEnabled: settings.qualityPipelineEnabled !== false,
    contextSize: clampNumber(settings.contextSize, 1024, 32768, DEFAULT_MODEL_SETTINGS.contextSize),
    temperature: clampNumber(settings.temperature, 0, 2, DEFAULT_MODEL_SETTINGS.temperature),
    maxOutputTokens: clampNumber(
      settings.maxOutputTokens,
      128,
      8192,
      DEFAULT_MODEL_SETTINGS.maxOutputTokens,
    ),
    accessProfileId: normalizeAccessProfileId(settings.accessProfileId),
  };
}

function normalizeRoleProfiles(
  roleProfiles: LocalModelSettings["roleProfiles"],
  settings: LocalModelSettings,
): LocalModelSettings["roleProfiles"] {
  if (!roleProfiles?.length) {
    return undefined;
  }

  return roleProfiles
    .filter((profile) => ["chat", "planner", "coder", "reviewer"].includes(profile.roleId))
    .map((profile) => ({
      ...profile,
      providerId: profile.providerId || settings.runtime,
      endpointUrl: profile.endpointUrl?.trim() || settings.endpointUrl.trim(),
      modelId: profile.modelId?.trim() || settings.modelName.trim() || DEFAULT_MODEL_SETTINGS.modelName,
      enabled: profile.enabled !== false,
      contextLimit: clampNumber(profile.contextLimit, 1024, 32768, settings.contextSize),
      outputLimit: clampNumber(profile.outputLimit, 128, 8192, settings.maxOutputTokens),
      temperature: clampNumber(profile.temperature, 0, 2, settings.temperature),
      firstTokenTimeoutMs: clampNumber(profile.firstTokenTimeoutMs, 1_000, 120_000, 30_000),
      totalTimeoutMs: clampNumber(profile.totalTimeoutMs, 5_000, 600_000, 180_000),
      maxAttempts: clampNumber(profile.maxAttempts, 1, 5, 1),
      memoryClass:
        profile.memoryClass === "large" || profile.memoryClass === "small" ? profile.memoryClass : "medium",
      lastHealthState: profile.lastHealthState ?? "unknown",
    }));
}

function normalizeRoleModelNames(
  roleModelNames: LocalModelSettings["roleModelNames"],
  fallbackModelName: string,
): LocalModelSettings["roleModelNames"] {
  const defaults = DEFAULT_MODEL_SETTINGS.roleModelNames ?? {};
  const fallback = fallbackModelName.trim() || DEFAULT_MODEL_SETTINGS.modelName;
  return {
    router: roleModelNames?.router?.trim() || defaults.router || fallback,
    requirement_reasoner:
      roleModelNames?.requirement_reasoner?.trim() || defaults.requirement_reasoner || fallback,
    planner: roleModelNames?.planner?.trim() || defaults.planner || fallback,
    coder: roleModelNames?.coder?.trim() || defaults.coder || fallback,
    test_analyzer: roleModelNames?.test_analyzer?.trim() || defaults.test_analyzer || fallback,
    reviewer: roleModelNames?.reviewer?.trim() || defaults.reviewer || fallback,
    summary: roleModelNames?.summary?.trim() || defaults.summary || fallback,
  };
}

export function isLocalEndpoint(endpointUrl: string): boolean {
  if (endpointUrl.startsWith("/")) {
    return true;
  }

  try {
    const parsed = new URL(endpointUrl);
    const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
    return hostname === "localhost" || hostname === "::1" || hostname.startsWith("127.");
  } catch {
    return false;
  }
}

export function getLocalAiRuntimePath(): "tauri-proxy" | "browser-fetch" {
  return isTauriRuntime() ? "tauri-proxy" : "browser-fetch";
}

export function shouldUpgradeLegacyDefaultSettings(settings: LocalModelSettings): boolean {
  return (
    settings.runtime === "openai-compatible" &&
    settings.endpointUrl === LEGACY_DEFAULT_ENDPOINT &&
    settings.modelName === LEGACY_DEFAULT_MODEL &&
    !settings.allowExternalEndpoint
  );
}

export function getLocalAiRequestEndpoint(settings: LocalModelSettings): string {
  try {
    const endpoint = new URL(settings.endpointUrl);
    const isOllamaHost =
      ["localhost", "127.0.0.1", "::1"].includes(endpoint.hostname) && endpoint.port === "11434";
    const isViteDevServer =
      typeof window !== "undefined" &&
      window.location.hostname === "127.0.0.1" &&
      window.location.port === "5174";

    return isOllamaHost && isViteDevServer ? OLLAMA_BROWSER_PROXY_ENDPOINT : settings.endpointUrl;
  } catch {
    return settings.endpointUrl;
  }
}

export function assertEndpointAllowed(settings: LocalModelSettings) {
  if (!settings.endpointUrl) {
    throw new Error("Endpoint URL is required.");
  }

  if (!isLocalEndpoint(settings.endpointUrl) && !settings.allowExternalEndpoint) {
    throw new Error("External endpoints are blocked until explicitly allowed in Settings.");
  }
}

export async function healthCheck(settings: LocalModelSettings, signal?: AbortSignal): Promise<string> {
  assertEndpointAllowed(settings);

  if (settings.runtime === "ollama") {
    const result = isTauriRuntime()
      ? await createRuntimeOllamaProvider(settings).checkHealth()
      : await checkOllamaHealth(settings);
    if (result.state !== "available") {
      throw new Error(result.error?.safeMessage ?? `Ollama health state: ${result.state}`);
    }
    return `Ollama ${result.version ?? "unknown"} available at ${result.endpoint}.`;
  }

  if (isTauriRuntime()) {
    const result = await localModelHealthCheck(settings);
    return `${result.content} (${result.runtimePath}, ${result.providerKind}, ${result.endpoint})`;
  }

  const response = await fetch(getLocalAiRequestEndpoint(settings), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: settings.modelName,
      messages: [
        {
          role: "user",
          content: "Reply with exactly: CLUEX_LOCAL_OK",
        },
      ],
      temperature: 0,
      max_tokens: 16,
      stream: false,
    }),
    signal,
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `Endpoint returned HTTP ${response.status}${body ? `: ${body.slice(0, 240)}` : ""}.`,
    );
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string }; text?: string }>;
  };
  const content = data.choices?.[0]?.message?.content ?? data.choices?.[0]?.text ?? "";
  return content.trim() || "Endpoint responded without text.";
}

export async function streamChatCompletion({ settings, messages, onFirstToken, onToken, signal }: StreamChatOptions) {
  assertEndpointAllowed(settings);

  if (settings.runtime === "ollama") {
    const provider = isTauriRuntime()
      ? createRuntimeOllamaProvider(settings)
      : createOllamaProvider({ endpoint: getOllamaEndpointFromSettings(settings) });
    await provider.streamChat(
      {
        firstTokenTimeoutMs: settings.firstTokenTimeoutMs,
        maxOutputTokens: settings.maxOutputTokens,
        messages,
        modelId: settings.modelName,
        requestId: `legacy_${Date.now()}`,
        temperature: settings.temperature,
        totalTimeoutMs: settings.totalTimeoutMs,
      },
      (event) => {
        if (event.type === "content") {
          onToken(event.content);
          return;
        }
        onFirstToken?.(event.firstTokenLatencyMs ?? 0);
      },
      signal,
    );
    return;
  }

  if (isTauriRuntime()) {
    if (signal?.aborted) {
      throw new Error("Local model request was cancelled before it started.");
    }
    const result = await localModelChatCompletion({ settings, messages });
    onToken(result.content);
    return;
  }

  const response = await fetch(getLocalAiRequestEndpoint(settings), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: settings.modelName,
      messages,
      temperature: settings.temperature,
      max_tokens: settings.maxOutputTokens,
      stream: true,
    }),
    signal,
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `Endpoint returned HTTP ${response.status}${body ? `: ${body.slice(0, 240)}` : ""}.`,
    );
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("text/event-stream")) {
    await emitNonStreamContent(response, onToken);
    return;
  }

  if (!response.body) {
    throw new Error("Endpoint returned a streaming response without a readable body.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const token = parseOpenAiStreamLine(line);
      if (token) {
        onToken(token);
      }
    }
  }

  const trailingToken = parseOpenAiStreamLine(buffer);
  if (trailingToken) {
    onToken(trailingToken);
  }
}

export async function listInstalledOllamaModels(settings: LocalModelSettings): Promise<OllamaModelMetadata[]> {
  return isTauriRuntime() ? createRuntimeOllamaProvider(settings).listModels() : listOllamaModels(settings);
}

export async function checkOllamaRuntime(settings: LocalModelSettings): Promise<OllamaHealthResult> {
  return isTauriRuntime() ? createRuntimeOllamaProvider(settings).checkHealth() : checkOllamaHealth(settings);
}

export async function testSelectedOllamaModel(settings: LocalModelSettings): Promise<string> {
  if (isTauriRuntime()) {
    try {
      const provider = createRuntimeOllamaProvider(settings);
      const modelId = settings.modelName.trim();
      const installed = await provider.listModels();
      const installedIds = installed.map((model) => model.id);
      if (installed.length === 0) {
        throw new Error("Ollama is running, but no installed chat model was found.");
      }
      if (!installedIds.includes(modelId)) {
        throw new Error("The selected Ollama model is not installed.");
      }
      let text = "";
      await provider.streamChat(
        {
          firstTokenTimeoutMs: 30_000,
          maxOutputTokens: 16,
          messages: [{ role: "user", content: "Reply with exactly: CLUEX_OLLAMA_OK" }],
          modelId,
          requestId: `selected_model_test_${Date.now()}`,
          temperature: 0,
          totalTimeoutMs: 60_000,
        },
        (event) => {
          if (event.type === "content") {
            text += event.content;
          }
        },
      );
      return text.trim() || "Selected-model test completed without assistant text.";
    } catch (caught) {
      if (isOllamaProviderError(caught)) {
        throw new Error(
          `${caught.structured.safeMessage} Diagnostic: ${caught.structured.diagnosticSummary}`,
        );
      }
      throw caught;
    }
  }
  return runSelectedOllamaModelTest(settings);
}

async function emitNonStreamContent(response: Response, onToken: (token: string) => void) {
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error("Endpoint returned a non-stream response that was not valid JSON.");
  }

  const content = extractNonStreamContent(data);
  if (!content) {
    throw new Error("Endpoint response did not include assistant content.");
  }

  onToken(content);
}

function parseOpenAiStreamLine(line: string): string {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.startsWith("data:")) {
    return "";
  }

  const payload = trimmed.replace(/^data:\s*/, "");
  if (payload === "[DONE]") {
    return "";
  }

  try {
    const parsed = JSON.parse(payload) as {
      choices?: Array<{
        delta?: { content?: string };
        message?: { content?: string };
        text?: string;
      }>;
    };
    return (
      parsed.choices?.[0]?.delta?.content ??
      parsed.choices?.[0]?.message?.content ??
      parsed.choices?.[0]?.text ??
      ""
    );
  } catch {
    return "";
  }
}

function extractNonStreamContent(data: unknown): string {
  const parsed = data as {
    choices?: Array<{
      message?: { content?: string };
      text?: string;
    }>;
  };
  return parsed.choices?.[0]?.message?.content ?? parsed.choices?.[0]?.text ?? "";
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, value));
}

export function normalizeAccessProfileId(value: LocalModelSettings["accessProfileId"]) {
  if (value === "ask_for_approval" || value === "approve_for_me" || value === "full_access") {
    return value;
  }

  return DEFAULT_MODEL_SETTINGS.accessProfileId;
}
