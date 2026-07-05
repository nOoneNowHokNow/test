import type { LocalModelSettings, RuntimeType } from "./types";
import { isLocalEndpoint } from "./localAi";

export type LocalAiDiagnostic = {
  title: string;
  detail: string;
  nextStep: string;
};

export function diagnoseLocalAiError(
  error: unknown,
  settings: LocalModelSettings,
): LocalAiDiagnostic {
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();

  if (!isLocalEndpoint(settings.endpointUrl) && !settings.allowExternalEndpoint) {
    return {
      title: "External endpoint blocked",
      detail: "This endpoint is not localhost, and Cluex blocks non-local AI endpoints by default.",
      nextStep: "Use a local endpoint such as 127.0.0.1 or explicitly enable non-local endpoints only if you understand the privacy risk.",
    };
  }

  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("could not connect to local model endpoint") ||
    lower.includes("connection refused") ||
    lower.includes("econnrefused")
  ) {
    return {
      title: "Local runtime is not reachable",
      detail: "Cluex could not connect to the configured local AI endpoint.",
      nextStep: getRuntimeTroubleshooting(settings.runtime),
    };
  }

  if (lower.includes("cors")) {
    return {
      title: "Browser request blocked by CORS",
      detail: "The local runtime responded in a way the browser preview cannot read.",
      nextStep: "Run Cluex as the Tauri desktop app or enable localhost browser requests in your local runtime.",
    };
  }

  if (lower.includes("http 404")) {
    return {
      title: "Wrong endpoint path",
      detail: "The server is reachable, but the configured Chat Completions path was not found.",
      nextStep: "Confirm the endpoint ends with /v1/chat/completions for an OpenAI-compatible runtime.",
    };
  }

  if (lower.includes("http 400") || lower.includes("http 500")) {
    return {
      title: "Model request was rejected",
      detail: "The runtime is reachable, but it rejected the model request.",
      nextStep: "Check that the selected model name is loaded and matches the runtime's model identifier exactly.",
    };
  }

  if (lower.includes("endpoint url is required")) {
    return {
      title: "Endpoint URL is missing",
      detail: "Cluex needs a local Chat Completions endpoint before it can run a health check.",
      nextStep: "Apply a runtime preset or enter a localhost endpoint manually.",
    };
  }

  return {
    title: "Local AI health check failed",
    detail: message || "The local runtime did not complete the health check.",
    nextStep: getRuntimeTroubleshooting(settings.runtime),
  };
}

export function getRuntimeTroubleshooting(runtime: RuntimeType): string {
  if (runtime === "ollama") {
    return "Start Ollama, pull a model such as qwen2.5-coder:3b, then confirm Ollama is serving http://127.0.0.1:11434.";
  }

  if (runtime === "lm-studio") {
    return "Open LM Studio, load a model, enable the local server, and confirm the port is 1234.";
  }

  if (runtime === "llama-cpp") {
    return "Start llama.cpp server with a GGUF model and an OpenAI-compatible endpoint, commonly on port 8080.";
  }

  if (runtime === "koboldcpp") {
    return "Start KoboldCpp and enable an OpenAI-compatible API endpoint, commonly on port 5001.";
  }

  return "Start your local OpenAI-compatible runtime and confirm the endpoint URL, port, and model name.";
}

export function getRuntimeStartupCommand(runtime: RuntimeType, modelName: string): string {
  if (runtime === "ollama") {
    return `ollama run ${modelName || "qwen2.5-coder:3b"}`;
  }

  if (runtime === "llama-cpp") {
    return "llama-server -m path\\to\\model.gguf --host 127.0.0.1 --port 8080";
  }

  if (runtime === "lm-studio") {
    return "Open LM Studio -> Developer -> Start Server";
  }

  if (runtime === "koboldcpp") {
    return "Start KoboldCpp.exe -> load GGUF -> enable OpenAI-compatible API";
  }

  return "Start your local OpenAI-compatible server";
}
