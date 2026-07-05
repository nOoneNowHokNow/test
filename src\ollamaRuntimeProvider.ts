import {
  isTauriRuntime,
  listenToOllamaStream,
  ollamaCancelRequest,
  ollamaHealthCheck,
  ollamaListModels,
  ollamaStreamChat,
} from "./tauriBackend";
import type { LocalModelSettings } from "./types";
import {
  createOllamaError,
  createOllamaProvider,
  getOllamaEndpointFromSettings,
  type OllamaChatRequest,
  type OllamaHealthResult,
  type OllamaModelCapabilities,
  type OllamaModelMetadata,
  type OllamaProvider,
  type OllamaStreamEvent,
} from "./ollamaProvider";
import { deriveOllamaModelCapabilities } from "./hardware/h1ModelProfile";

export function createRuntimeOllamaProvider(settings: LocalModelSettings): OllamaProvider {
  if (isTauriRuntime()) {
    return createTauriOllamaProvider(settings);
  }
  return createOllamaProvider({ endpoint: getOllamaEndpointFromSettings(settings) });
}

function createTauriOllamaProvider(settings: LocalModelSettings): OllamaProvider {
  const endpoint = getOllamaEndpointFromSettings(settings);
  return {
    async checkHealth(): Promise<OllamaHealthResult> {
      const result = await ollamaHealthCheck(endpoint);
      return {
        endpoint: result.endpoint,
        error: result.errorCode
          ? createOllamaError(normalizeNativeCode(result.errorCode), {
              diagnosticSummary: result.diagnosticSummary ?? result.safeMessage ?? result.errorCode,
              retryable: result.state !== "incompatible",
              safeMessage: result.safeMessage,
            }).structured
          : undefined,
        state: normalizeHealthState(result.state),
        version: result.version,
      };
    },

    async listModels(): Promise<OllamaModelMetadata[]> {
      const result = await ollamaListModels(endpoint);
      return result.models.map((model) => ({
        details: model.details,
        digest: model.digest,
        id: model.id,
        modifiedAt: model.modifiedAt,
        name: model.name,
        sizeBytes: model.sizeBytes,
      }));
    },

    getModelCapabilities(modelId: string, metadata?: OllamaModelMetadata): OllamaModelCapabilities {
      return metadata
        ? deriveOllamaModelCapabilities(metadata)
        : {
            chat: "supported",
            contextLength: { known: false },
            modelId,
            streaming: "supported",
            structuredOutput: "unknown",
            tools: "unknown",
          };
    },

    async streamChat(
      request: OllamaChatRequest,
      onEvent: (event: OllamaStreamEvent) => void,
      abortSignal?: AbortSignal,
    ): Promise<void> {
      let settled = false;
      let unlisten: (() => void) | undefined;
      let rejectAbort: ((error: unknown) => void) | undefined;
      const createCancelledError = () =>
        createOllamaError("cancelled", {
          diagnosticSummary: "Ollama request was cancelled by Cluex before native streaming completed.",
          requestId: request.requestId,
          retryable: false,
        });
      const abortPromise = new Promise<never>((_, reject) => {
        rejectAbort = reject;
      });
      const abortListener = () => {
        void ollamaCancelRequest(request.requestId).catch(() => undefined);
        rejectAbort?.(createCancelledError());
      };
      try {
        if (abortSignal?.aborted) {
          throw createCancelledError();
        }
        abortSignal?.addEventListener("abort", abortListener, { once: true });
        unlisten = await listenToOllamaStream((event) => {
          if (event.requestId !== request.requestId || settled || abortSignal?.aborted) {
            return;
          }
          if (event.eventType === "content" && event.content) {
            onEvent({ content: event.content, requestId: request.requestId, type: "content" });
          }
        });
        const terminal = await Promise.race([
          ollamaStreamChat({
            endpointUrl: endpoint,
            firstTokenTimeoutMs: request.firstTokenTimeoutMs,
            maxOutputTokens: request.maxOutputTokens,
            messages: request.messages,
            modelName: request.modelId,
            requestId: request.requestId,
            temperature: request.temperature,
            totalTimeoutMs: request.totalTimeoutMs,
          }),
          abortPromise,
        ]);
        settled = true;
        if (terminal.outcome !== "completed") {
          throw createOllamaError(normalizeNativeCode(terminal.errorCode ?? terminal.outcome), {
            diagnosticSummary:
              terminal.diagnosticSummary ?? terminal.safeMessage ?? `Native Ollama outcome: ${terminal.outcome}`,
            requestId: request.requestId,
            retryable: terminal.retryable ?? terminal.outcome !== "cancelled",
            safeMessage: terminal.safeMessage,
          });
        }
        onEvent({
          firstTokenLatencyMs: terminal.firstTokenLatencyMs,
          requestId: request.requestId,
          totalDurationMs: terminal.totalDurationMs,
          type: "done",
        });
      } catch (caught) {
        settled = true;
        if (caught && typeof caught === "object" && "structured" in caught) {
          throw caught;
        }
        throw createOllamaError("connection_lost", {
          diagnosticSummary: caught instanceof Error ? caught.message : String(caught),
          requestId: request.requestId,
          retryable: true,
        });
      } finally {
        abortSignal?.removeEventListener("abort", abortListener);
        unlisten?.();
      }
    },
  };
}

function normalizeHealthState(state: string): OllamaHealthResult["state"] {
  if (
    state === "checking" ||
    state === "available" ||
    state === "unavailable" ||
    state === "timed_out" ||
    state === "incompatible" ||
    state === "error"
  ) {
    return state;
  }
  return "error";
}

function normalizeNativeCode(code: string) {
  switch (code) {
    case "provider_unavailable":
    case "no_models_installed":
    case "model_not_found":
    case "model_load_failed":
    case "request_rejected":
    case "first_token_timeout":
    case "total_timeout":
    case "cancelled":
    case "context_limit_exceeded":
    case "malformed_stream":
    case "connection_lost":
    case "server_error":
    case "incompatible_provider":
    case "durable_persistence_error":
    case "unknown_provider_error":
      return code;
    default:
      return "unknown_provider_error";
  }
}
