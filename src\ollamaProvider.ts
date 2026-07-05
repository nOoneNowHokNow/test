import type { LocalModelSettings } from "./types";
import { deriveOllamaModelCapabilities } from "./hardware/h1ModelProfile";

export const OLLAMA_DEFAULT_ENDPOINT = "http://127.0.0.1:11434";
export const OLLAMA_FIRST_TOKEN_TIMEOUT_MS = 45_000;
export const OLLAMA_TOTAL_TIMEOUT_MS = 180_000;

export type OllamaHealthState =
  | "checking"
  | "available"
  | "unavailable"
  | "timed_out"
  | "incompatible"
  | "error";

export type OllamaErrorCode =
  | "provider_unavailable"
  | "no_models_installed"
  | "model_not_found"
  | "model_load_failed"
  | "request_rejected"
  | "first_token_timeout"
  | "total_timeout"
  | "cancelled"
  | "context_limit_exceeded"
  | "malformed_stream"
  | "connection_lost"
  | "server_error"
  | "incompatible_provider"
  | "durable_persistence_error"
  | "unknown_provider_error";

export type OllamaStructuredError = {
  code: OllamaErrorCode;
  diagnosticSummary: string;
  metadata?: Record<string, string | number | boolean | null>;
  requestId?: string;
  retryable: boolean;
  safeMessage: string;
};

export class OllamaProviderError extends Error {
  readonly structured: OllamaStructuredError;

  constructor(structured: OllamaStructuredError) {
    super(structured.safeMessage);
    this.name = "OllamaProviderError";
    this.structured = structured;
  }
}

export type OllamaModelMetadata = {
  details?: {
    family?: string;
    format?: string;
    parameterSize?: string;
    quantizationLevel?: string;
  };
  digest?: string;
  id: string;
  modifiedAt?: string;
  name: string;
  sizeBytes?: number;
};

export type OllamaModelCapabilities = {
  chat: "supported" | "unsupported";
  contextLength: { known: boolean; tokens?: number };
  modelId: string;
  streaming: "supported" | "unsupported";
  structuredOutput: "unknown" | "unsupported" | "supported";
  tools: "unknown" | "unsupported" | "supported";
};

export type OllamaHealthResult = {
  endpoint: string;
  error?: OllamaStructuredError;
  state: OllamaHealthState;
  version?: string;
};

export type OllamaChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type OllamaChatRequest = {
  firstTokenTimeoutMs?: number;
  maxOutputTokens: number;
  messages: OllamaChatMessage[];
  modelId: string;
  requestId: string;
  temperature: number;
  totalTimeoutMs?: number;
};

export type OllamaStreamEvent =
  | { type: "content"; content: string; requestId: string }
  | {
      type: "done";
      firstTokenLatencyMs?: number;
      requestId: string;
      totalDurationMs: number;
    };

export type OllamaProvider = {
  checkHealth(signal?: AbortSignal): Promise<OllamaHealthResult>;
  getModelCapabilities(modelId: string, metadata?: OllamaModelMetadata): OllamaModelCapabilities;
  listModels(signal?: AbortSignal): Promise<OllamaModelMetadata[]>;
  streamChat(
    request: OllamaChatRequest,
    onEvent: (event: OllamaStreamEvent) => void,
    abortSignal?: AbortSignal,
  ): Promise<void>;
};

type FetchLike = typeof fetch;

type CreateOllamaProviderOptions = {
  endpoint: string;
  fetchImpl?: FetchLike;
  now?: () => number;
};

type OllamaTagsResponse = {
  models?: Array<{
    details?: {
      family?: string;
      format?: string;
      parameter_size?: string;
      quantization_level?: string;
    };
    digest?: string;
    model?: string;
    modified_at?: string;
    name?: string;
    size?: number;
  }>;
};

type OllamaStreamPayload = {
  done?: boolean;
  error?: string;
  message?: {
    content?: string;
    role?: string;
  };
};

export function createOllamaProvider(options: CreateOllamaProviderOptions): OllamaProvider {
  const endpoint = normalizeOllamaEndpoint(options.endpoint);
  assertCertifiedOllamaEndpoint(endpoint);
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => Date.now());

  return {
    async checkHealth(signal) {
      const controller = createLinkedAbortController(signal);
      const timeout = globalThis.setTimeout(() => controller.abort("health_timeout"), 5_000);
      try {
        const response = await fetchImpl(`${endpoint}/api/version`, {
          method: "GET",
          signal: controller.signal,
        });
        if (!response.ok) {
          return {
            endpoint,
            error: createOllamaError("server_error", {
              diagnosticSummary: `Ollama version endpoint returned HTTP ${response.status}.`,
              metadata: { status: response.status },
              retryable: true,
            }).structured,
            state: "error",
          };
        }
        const parsed = (await response.json()) as { version?: string };
        if (typeof parsed.version !== "string" || !parsed.version.trim()) {
          return {
            endpoint,
            error: createOllamaError("incompatible_provider", {
              diagnosticSummary: "Ollama version response did not include a version string.",
              retryable: false,
            }).structured,
            state: "incompatible",
          };
        }
        return { endpoint, state: "available", version: parsed.version.trim() };
      } catch (caught) {
        const code = controller.signal.aborted ? "timed_out" : "unavailable";
        return {
          endpoint,
          error: createOllamaError(code === "timed_out" ? "provider_unavailable" : "provider_unavailable", {
            diagnosticSummary:
              code === "timed_out"
                ? "Ollama health check timed out."
                : `Ollama health check failed: ${safeCaughtMessage(caught)}`,
            retryable: true,
          }).structured,
          state: code,
        };
      } finally {
        globalThis.clearTimeout(timeout);
      }
    },

    async listModels(signal) {
      const response = await fetchImpl(`${endpoint}/api/tags`, { method: "GET", signal });
      if (!response.ok) {
        throw createOllamaError("server_error", {
          diagnosticSummary: `Ollama model list returned HTTP ${response.status}.`,
          metadata: { status: response.status },
          retryable: true,
        });
      }
      const parsed = (await response.json()) as OllamaTagsResponse;
      return normalizeOllamaModels(parsed);
    },

    getModelCapabilities(modelId, metadata) {
      return metadata
        ? deriveOllamaModelCapabilities(metadata)
        : {
            chat: "supported",
            contextLength: { known: false },
            modelId: normalizeModelId(modelId),
            streaming: "supported",
            structuredOutput: "unknown",
            tools: "unknown",
          };
    },

    async streamChat(request, onEvent, abortSignal) {
      const startedAt = now();
      const controller = createLinkedAbortController(abortSignal);
      let terminalAbortCode: OllamaErrorCode | undefined;
      let sawDone = false;
      let sawFirstToken = false;
      let firstTokenLatencyMs: number | undefined;

      const failByTimeout = (code: OllamaErrorCode) => {
        terminalAbortCode = code;
        controller.abort(code);
      };
      const throwIfAborted = () => {
        if (!controller.signal.aborted) {
          return;
        }
        throw createOllamaError(terminalAbortCode ?? "cancelled", {
          diagnosticSummary:
            terminalAbortCode === "first_token_timeout"
              ? "Ollama did not produce a first token within the configured timeout."
              : terminalAbortCode === "total_timeout"
                ? "Ollama did not finish within the configured total timeout."
                : "Ollama request was cancelled.",
          requestId: request.requestId,
          retryable: terminalAbortCode ? terminalAbortCode !== "cancelled" : false,
        });
      };
      const firstTokenTimeout = globalThis.setTimeout(
        () => failByTimeout("first_token_timeout"),
        request.firstTokenTimeoutMs ?? OLLAMA_FIRST_TOKEN_TIMEOUT_MS,
      );
      const totalTimeout = globalThis.setTimeout(
        () => failByTimeout("total_timeout"),
        request.totalTimeoutMs ?? OLLAMA_TOTAL_TIMEOUT_MS,
      );

      try {
        const response = await fetchImpl(`${endpoint}/api/chat`, {
          body: JSON.stringify({
            model: request.modelId,
            messages: request.messages,
            options: {
              num_predict: request.maxOutputTokens,
              temperature: request.temperature,
            },
            stream: true,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
          signal: controller.signal,
        });
        throwIfAborted();
        if (!response.ok) {
          const body = await response.text().catch(() => "");
          throw mapOllamaHttpError(response.status, body, request.requestId);
        }
        if (!response.body) {
          throw createOllamaError("malformed_stream", {
            diagnosticSummary: "Ollama returned a streaming response without a readable body.",
            requestId: request.requestId,
            retryable: true,
          });
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          throwIfAborted();
          const { done, value } = await reader.read();
          throwIfAborted();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            const event = parseOllamaStreamLine(line, request.requestId);
            if (event.type === "done") {
              sawDone = true;
              continue;
            }
            if (!event.content) {
              continue;
            }
            if (!sawFirstToken) {
              sawFirstToken = true;
              firstTokenLatencyMs = Math.max(0, now() - startedAt);
              globalThis.clearTimeout(firstTokenTimeout);
            }
            onEvent(event);
            throwIfAborted();
          }
        }
        throwIfAborted();
        const trailing = buffer.trim();
        if (trailing) {
          const event = parseOllamaStreamLine(trailing, request.requestId);
          if (event.type === "done") {
            sawDone = true;
          } else if (event.content) {
            if (!sawFirstToken) {
              sawFirstToken = true;
              firstTokenLatencyMs = Math.max(0, now() - startedAt);
              globalThis.clearTimeout(firstTokenTimeout);
            }
            onEvent(event);
            throwIfAborted();
          }
        }
        throwIfAborted();
        if (!sawDone) {
          throw createOllamaError("connection_lost", {
            diagnosticSummary: "Ollama stream ended before a done event.",
            requestId: request.requestId,
            retryable: true,
          });
        }
        onEvent({
          firstTokenLatencyMs,
          requestId: request.requestId,
          totalDurationMs: Math.max(0, now() - startedAt),
          type: "done",
        });
      } catch (caught) {
        if (caught instanceof OllamaProviderError) {
          throw caught;
        }
        if (controller.signal.aborted) {
          throw createOllamaError(terminalAbortCode ?? "cancelled", {
            diagnosticSummary:
              terminalAbortCode === "first_token_timeout"
                ? "Ollama did not produce a first token within the configured timeout."
                : terminalAbortCode === "total_timeout"
                  ? "Ollama did not finish within the configured total timeout."
                  : "Ollama request was cancelled.",
            requestId: request.requestId,
            retryable: terminalAbortCode ? terminalAbortCode !== "cancelled" : false,
          });
        }
        throw createOllamaError("connection_lost", {
          diagnosticSummary: `Ollama stream failed: ${safeCaughtMessage(caught)}`,
          requestId: request.requestId,
          retryable: true,
        });
      } finally {
        globalThis.clearTimeout(firstTokenTimeout);
        globalThis.clearTimeout(totalTimeout);
      }
    },
  };
}

export async function listOllamaModels(settings: LocalModelSettings): Promise<OllamaModelMetadata[]> {
  return createOllamaProvider({ endpoint: getOllamaEndpointFromSettings(settings) }).listModels();
}

export async function checkOllamaHealth(settings: LocalModelSettings): Promise<OllamaHealthResult> {
  return createOllamaProvider({ endpoint: getOllamaEndpointFromSettings(settings) }).checkHealth();
}

export async function runSelectedOllamaModelTest(settings: LocalModelSettings): Promise<string> {
  const provider = createOllamaProvider({ endpoint: getOllamaEndpointFromSettings(settings) });
  const modelId = normalizeModelId(settings.modelName);
  if (!modelId) {
    throw createOllamaError("model_not_found", {
      diagnosticSummary: "No selected Ollama model was configured.",
      retryable: false,
    });
  }
  const installed = await provider.listModels();
  assertSelectedModelInstalled(installed, modelId);
  let text = "";
  await provider.streamChat(
    {
      firstTokenTimeoutMs: Math.min(OLLAMA_FIRST_TOKEN_TIMEOUT_MS, 30_000),
      maxOutputTokens: 16,
      messages: [{ role: "user", content: "Reply with exactly: CLUEX_OLLAMA_OK" }],
      modelId,
      requestId: createOllamaRequestId(),
      temperature: 0,
      totalTimeoutMs: Math.min(OLLAMA_TOTAL_TIMEOUT_MS, 60_000),
    },
    (event) => {
      if (event.type === "content") {
        text += event.content;
      }
    },
  );
  if (!text.trim()) {
    throw createOllamaError("malformed_stream", {
      diagnosticSummary: "Selected-model test completed without assistant content.",
      retryable: true,
    });
  }
  return text.trim();
}

export function getOllamaEndpointFromSettings(settings: LocalModelSettings): string {
  return normalizeOllamaEndpoint(settings.endpointUrl || OLLAMA_DEFAULT_ENDPOINT);
}

export function normalizeOllamaEndpoint(endpointUrl: string): string {
  const trimmed = endpointUrl.trim() || OLLAMA_DEFAULT_ENDPOINT;
  const parsed = new URL(trimmed);
  return parsed.origin;
}

export function assertCertifiedOllamaEndpoint(endpointUrl: string): void {
  const parsed = new URL(endpointUrl);
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const isLoopback =
    hostname === "localhost" ||
    hostname === "::1" ||
    hostname === "0:0:0:0:0:0:0:1" ||
    /^127(?:\.\d{1,3}){3}$/.test(hostname);
  if (!isLoopback) {
    throw createOllamaError("request_rejected", {
      diagnosticSummary: `Blocked non-loopback Ollama endpoint host: ${hostname}.`,
      metadata: { host: hostname },
      retryable: false,
      safeMessage: "Certified Ollama mode only allows localhost, 127.0.0.1, or IPv6 loopback.",
    });
  }
}

export function normalizeModelId(modelId: string): string {
  return modelId.trim();
}

export function assertSelectedModelInstalled(models: OllamaModelMetadata[], modelId: string): void {
  if (models.length === 0) {
    throw createOllamaError("no_models_installed", {
      diagnosticSummary: "Ollama is reachable, but no installed models were returned.",
      retryable: false,
    });
  }
  if (!models.some((model) => model.id === modelId)) {
    throw createOllamaError("model_not_found", {
      diagnosticSummary: `Selected model '${modelId}' is not installed.`,
      metadata: { modelId },
      retryable: false,
    });
  }
}

export function createOllamaRequestId(): string {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return `ollama_request_${globalThis.crypto.randomUUID()}`;
  }
  return `ollama_request_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export function createOllamaError(
  code: OllamaErrorCode,
  input: {
    diagnosticSummary: string;
    metadata?: Record<string, string | number | boolean | null>;
    requestId?: string;
    retryable: boolean;
    safeMessage?: string;
  },
): OllamaProviderError {
  return new OllamaProviderError({
    code,
    diagnosticSummary: input.diagnosticSummary.slice(0, 500),
    metadata: input.metadata,
    requestId: input.requestId,
    retryable: input.retryable,
    safeMessage: input.safeMessage ?? defaultOllamaSafeMessage(code),
  });
}

export function isOllamaProviderError(caught: unknown): caught is OllamaProviderError {
  return caught instanceof OllamaProviderError;
}

export function formatOllamaErrorForUser(error: OllamaProviderError): string {
  const request = error.structured.requestId ? ` Request: ${error.structured.requestId}.` : "";
  return `${error.structured.safeMessage}${request}`;
}

export function estimateChatPromptTokens(messages: OllamaChatMessage[]): number {
  const chars = messages.reduce((sum, message) => sum + message.role.length + message.content.length, 0);
  return Math.ceil(chars / 4);
}

export function assertContextWithinConfiguredLimit(input: {
  estimatedPromptTokens: number;
  maxOutputTokens: number;
  requestId: string;
  settings: LocalModelSettings;
}) {
  const knownLimit = Number.isFinite(input.settings.contextSize) ? input.settings.contextSize : 0;
  if (knownLimit <= 0) {
    return;
  }
  const requested = input.estimatedPromptTokens + input.maxOutputTokens;
  if (requested > knownLimit) {
    throw createOllamaError("context_limit_exceeded", {
      diagnosticSummary: `Estimated prompt plus output budget exceeds configured context size (${requested} > ${knownLimit}).`,
      metadata: {
        estimatedPromptTokens: input.estimatedPromptTokens,
        maxOutputTokens: input.maxOutputTokens,
        configuredContextSize: knownLimit,
      },
      requestId: input.requestId,
      retryable: false,
    });
  }
}

function normalizeOllamaModels(response: OllamaTagsResponse): OllamaModelMetadata[] {
  const models: OllamaModelMetadata[] = [];
  for (const model of response.models ?? []) {
      const id = normalizeModelId(model.name ?? model.model ?? "");
      if (!id) continue;
      models.push({
        details: model.details
          ? {
              family: model.details.family,
              format: model.details.format,
              parameterSize: model.details.parameter_size,
              quantizationLevel: model.details.quantization_level,
            }
          : undefined,
        digest: model.digest,
        id,
        modifiedAt: model.modified_at,
        name: id,
        sizeBytes: model.size,
      });
  }
  return models.sort((left, right) => left.id.localeCompare(right.id));
}

function parseOllamaStreamLine(line: string, requestId: string): OllamaStreamEvent {
  const trimmed = line.trim();
  if (!trimmed) {
    return { content: "", requestId, type: "content" };
  }
  let parsed: OllamaStreamPayload;
  try {
    parsed = JSON.parse(trimmed) as OllamaStreamPayload;
  } catch {
    throw createOllamaError("malformed_stream", {
      diagnosticSummary: "Ollama stream returned a malformed JSON line.",
      requestId,
      retryable: true,
    });
  }
  if (typeof parsed.error === "string" && parsed.error.trim()) {
    throw mapOllamaProviderMessage(parsed.error, requestId);
  }
  if (parsed.done) {
    return { firstTokenLatencyMs: undefined, requestId, totalDurationMs: 0, type: "done" };
  }
  return {
    content: parsed.message?.content ?? "",
    requestId,
    type: "content",
  };
}

function mapOllamaHttpError(status: number, body: string, requestId?: string): OllamaProviderError {
  return mapOllamaProviderMessage(body || `HTTP ${status}`, requestId, status);
}

function mapOllamaProviderMessage(message: string, requestId?: string, status?: number): OllamaProviderError {
  const lower = message.toLowerCase();
  if (/context|num_ctx|token|too large|maximum/.test(lower)) {
    return createOllamaError("context_limit_exceeded", {
      diagnosticSummary: sanitizeProviderMessage(message),
      metadata: status ? { status } : undefined,
      requestId,
      retryable: false,
    });
  }
  if (/not found|pull model|model.+missing/.test(lower) || status === 404) {
    return createOllamaError("model_not_found", {
      diagnosticSummary: sanitizeProviderMessage(message),
      metadata: status ? { status } : undefined,
      requestId,
      retryable: false,
    });
  }
  if (/load|runner|memory|cuda|vram/.test(lower)) {
    return createOllamaError("model_load_failed", {
      diagnosticSummary: sanitizeProviderMessage(message),
      metadata: status ? { status } : undefined,
      requestId,
      retryable: true,
    });
  }
  return createOllamaError(status && status >= 500 ? "server_error" : "unknown_provider_error", {
    diagnosticSummary: sanitizeProviderMessage(message),
    metadata: status ? { status } : undefined,
    requestId,
    retryable: true,
  });
}

function defaultOllamaSafeMessage(code: OllamaErrorCode): string {
  switch (code) {
    case "provider_unavailable":
      return "Ollama is not reachable on the configured local endpoint.";
    case "no_models_installed":
      return "Ollama is running, but no installed chat model was found.";
    case "model_not_found":
      return "The selected Ollama model is not installed.";
    case "model_load_failed":
      return "Ollama could not load the selected model.";
    case "request_rejected":
      return "The Ollama request was rejected by Cluex policy.";
    case "first_token_timeout":
      return "The model did not produce a first token before the timeout.";
    case "total_timeout":
      return "The model response exceeded the total timeout.";
    case "cancelled":
      return "The model response was cancelled.";
    case "context_limit_exceeded":
      return "The request is too large for the selected model context.";
    case "malformed_stream":
      return "Ollama returned a malformed streaming response.";
    case "connection_lost":
      return "The Ollama connection ended before completion.";
    case "server_error":
      return "Ollama returned a server error.";
    case "incompatible_provider":
      return "The configured endpoint does not look like a compatible Ollama server.";
    case "durable_persistence_error":
      return "Cluex could not persist the model request state.";
    case "unknown_provider_error":
      return "Ollama returned an unknown provider error.";
  }
}

function sanitizeProviderMessage(message: string): string {
  return message.replace(/\s+/g, " ").trim().slice(0, 500);
}

function safeCaughtMessage(caught: unknown): string {
  return caught instanceof Error ? caught.message.slice(0, 240) : String(caught).slice(0, 240);
}

function createLinkedAbortController(signal?: AbortSignal): AbortController {
  const controller = new AbortController();
  if (!signal) {
    return controller;
  }
  if (signal.aborted) {
    controller.abort(signal.reason);
    return controller;
  }
  signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true });
  return controller;
}

