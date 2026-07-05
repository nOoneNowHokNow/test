import type { LocalModelSettings } from "./types";
import {
  assertContextWithinConfiguredLimit,
  assertSelectedModelInstalled,
  createOllamaError,
  createOllamaRequestId,
  estimateChatPromptTokens,
  formatOllamaErrorForUser,
  getOllamaEndpointFromSettings,
  isOllamaProviderError,
  type OllamaChatMessage,
  type OllamaErrorCode,
  type OllamaModelMetadata,
  type OllamaProvider,
  type OllamaProviderError,
  type OllamaStructuredError,
} from "./ollamaProvider";
import { createRuntimeOllamaProvider } from "./ollamaRuntimeProvider";

export type OllamaRequestTerminalOutcome =
  | "completed"
  | "cancelled"
  | "first_token_timeout"
  | "total_timeout"
  | "failed";

export type OllamaRequestDiagnostics = {
  cancelTimestamp?: string;
  endpoint: string;
  errorCode?: OllamaErrorCode;
  firstTokenLatencyMs?: number;
  modelId: string;
  outcome: OllamaRequestTerminalOutcome;
  provider: "ollama";
  requestId: string;
  startedAt: string;
  terminalAt: string;
  totalDurationMs?: number;
};

export type OllamaControllerSubmitInput = {
  messages: OllamaChatMessage[];
  onDiagnostic?: (diagnostic: OllamaRequestDiagnostics) => void | Promise<void>;
  onError?: (error: OllamaStructuredError) => void | Promise<void>;
  onFinal?: (result: OllamaControllerTerminalResult) => void | Promise<void>;
  onFirstToken?: (latencyMs: number) => void;
  onStart?: (request: { modelId: string; requestId: string; startedAt: string }) => void | Promise<void>;
  onToken: (token: string) => void;
  settings: LocalModelSettings;
};

export type OllamaControllerTerminalResult = {
  assistantContent: string;
  diagnostics: OllamaRequestDiagnostics;
  error?: OllamaStructuredError;
  requestId: string;
};

type OllamaChatControllerOptions = {
  createProvider?: (settings: LocalModelSettings) => OllamaProvider;
  now?: () => Date;
};

type ActiveRequest = {
  abortController: AbortController;
  requestId: string;
};

export class OllamaChatController {
  private active: ActiveRequest | null = null;
  private readonly createProvider: (settings: LocalModelSettings) => OllamaProvider;
  private readonly now: () => Date;

  constructor(options: OllamaChatControllerOptions = {}) {
    this.createProvider =
      options.createProvider ?? ((settings) => createRuntimeOllamaProvider(settings));
    this.now = options.now ?? (() => new Date());
  }

  hasActiveRequest(): boolean {
    return this.active !== null;
  }

  cancelActiveRequest(): boolean {
    if (!this.active) {
      return false;
    }
    if (!this.active.abortController.signal.aborted) {
      this.active.abortController.abort("cancelled");
    }
    return true;
  }

  async submit(input: OllamaControllerSubmitInput): Promise<OllamaControllerTerminalResult> {
    if (this.active) {
      throw createOllamaError("request_rejected", {
        diagnosticSummary: "A generation request is already active.",
        retryable: false,
        safeMessage: "A response is already running. Stop it before sending another prompt.",
      });
    }

    const modelId = input.settings.modelName.trim();
    const requestId = createOllamaRequestId();
    const startedAt = this.now().toISOString();
    const abortController = new AbortController();
    const provider = this.createProvider(input.settings);
    this.active = { abortController, requestId };
    let assistantContent = "";
    let firstTokenLatencyMs: number | undefined;
    let totalDurationMs: number | undefined;

    const finish = async (
      outcome: OllamaRequestTerminalOutcome,
      error?: OllamaStructuredError,
    ): Promise<OllamaControllerTerminalResult> => {
      const terminalAt = this.now().toISOString();
      const diagnostics: OllamaRequestDiagnostics = {
        cancelTimestamp: outcome === "cancelled" ? terminalAt : undefined,
        endpoint: getOllamaEndpointFromSettings(input.settings),
        errorCode: error?.code,
        firstTokenLatencyMs,
        modelId,
        outcome,
        provider: "ollama",
        requestId,
        startedAt,
        terminalAt,
        totalDurationMs,
      };
      const result = {
        assistantContent,
        diagnostics,
        error,
        requestId,
      };
      try {
        await input.onDiagnostic?.(diagnostics);
        await input.onFinal?.(result);
      } catch (caught) {
        const persistenceError = createOllamaError("durable_persistence_error", {
          diagnosticSummary:
            caught instanceof Error
              ? caught.message
              : "Terminal Ollama request state could not be persisted.",
          requestId,
          retryable: true,
        });
        const failedAt = this.now().toISOString();
        const failedDiagnostics: OllamaRequestDiagnostics = {
          ...diagnostics,
          cancelTimestamp: undefined,
          errorCode: persistenceError.structured.code,
          outcome: "failed",
          terminalAt: failedAt,
        };
        const failedResult = {
          assistantContent,
          diagnostics: failedDiagnostics,
          error: persistenceError.structured,
          requestId,
        };
        await input.onError?.(persistenceError.structured);
        return failedResult;
      }
      return result;
    };

    try {
      await input.onStart?.({ modelId, requestId, startedAt });
      const models = await provider.listModels(abortController.signal);
      assertSelectedModelInstalled(models, modelId);
      assertContextWithinConfiguredLimit({
        estimatedPromptTokens: estimateChatPromptTokens(input.messages),
        maxOutputTokens: input.settings.maxOutputTokens,
        requestId,
        settings: input.settings,
      });
      await provider.streamChat(
        {
          maxOutputTokens: input.settings.maxOutputTokens,
          messages: input.messages,
          modelId,
          requestId,
          temperature: input.settings.temperature,
        },
        (event) => {
          if (this.active?.requestId !== requestId) {
            return;
          }
          if (event.type === "content") {
            assistantContent += event.content;
            input.onToken(event.content);
            return;
          }
          firstTokenLatencyMs = event.firstTokenLatencyMs;
          totalDurationMs = event.totalDurationMs;
          input.onFirstToken?.(event.firstTokenLatencyMs ?? 0);
        },
        abortController.signal,
      );
      return await finish("completed");
    } catch (caught) {
      const error = normalizeControllerError(caught, requestId);
      await input.onError?.(error.structured);
      const outcome = mapErrorCodeToOutcome(error.structured.code);
      return await finish(outcome, error.structured);
    } finally {
      if (this.active?.requestId === requestId) {
        this.active = null;
      }
    }
  }
}

export function normalizeControllerError(caught: unknown, requestId?: string): OllamaProviderError {
  if (isOllamaProviderError(caught)) {
    if (!requestId || caught.structured.requestId) {
      return caught;
    }
    return createOllamaError(caught.structured.code, {
      diagnosticSummary: caught.structured.diagnosticSummary,
      metadata: caught.structured.metadata,
      requestId,
      retryable: caught.structured.retryable,
      safeMessage: caught.structured.safeMessage,
    });
  }
  return createOllamaError("unknown_provider_error", {
    diagnosticSummary: caught instanceof Error ? caught.message : String(caught),
    requestId,
    retryable: true,
  });
}

export function mapErrorCodeToOutcome(code: OllamaErrorCode): OllamaRequestTerminalOutcome {
  if (code === "cancelled") return "cancelled";
  if (code === "first_token_timeout") return "first_token_timeout";
  if (code === "total_timeout") return "total_timeout";
  return "failed";
}

export function formatTerminalAssistantContent(input: {
  content: string;
  error?: OllamaStructuredError;
  outcome: OllamaRequestTerminalOutcome;
}): string {
  const content = input.content.trimEnd();
  if (input.outcome === "completed") {
    return content;
  }
  const marker =
    input.outcome === "cancelled"
      ? "[Cancelled before completion]"
      : input.outcome === "first_token_timeout"
        ? "[Stopped: first-token timeout]"
        : input.outcome === "total_timeout"
          ? "[Stopped: total timeout]"
          : `[Stopped: ${input.error?.code ?? "provider_error"}] ${input.error ? formatOllamaErrorForUser(new ErrorWrapper(input.error)) : ""}`.trim();
  return content ? `${content}\n\n${marker}` : marker;
}

export function createSafeModelMetadataSummary(models: OllamaModelMetadata[]): string {
  if (models.length === 0) {
    return "No Ollama models installed.";
  }
  return models
    .map((model) => `${model.id}${model.details?.parameterSize ? ` (${model.details.parameterSize})` : ""}`)
    .join(", ");
}

class ErrorWrapper extends Error {
  readonly structured: OllamaStructuredError;
  constructor(structured: OllamaStructuredError) {
    super(structured.safeMessage);
    this.structured = structured;
  }
}
