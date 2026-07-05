import type { LocalModelSettings, RuntimeType } from "./types";
import { normalizeSettings } from "./localAi";

export type RuntimePreset = {
  id: RuntimeType;
  label: string;
  endpointUrl: string;
  modelName: string;
  setupHint: string;
};

export type ModelProfilePreset = {
  id: "fast-3b" | "balanced-4b-7b" | "cpu-fallback";
  label: string;
  modelName: string;
  contextSize: number;
  maxOutputTokens: number;
  temperature: number;
  note: string;
};

export const runtimePresets: RuntimePreset[] = [
  {
    id: "ollama",
    label: "Ollama",
    endpointUrl: "http://127.0.0.1:11434",
    modelName: "qwen2.5-coder:3b",
    setupHint: "Start Ollama, pull a local model, then keep Ollama running in the background.",
  },
  {
    id: "lm-studio",
    label: "LM Studio",
    endpointUrl: "http://127.0.0.1:1234/v1/chat/completions",
    modelName: "qwen2.5-coder-3b-instruct",
    setupHint: "Open LM Studio, load a model, and enable the local OpenAI-compatible server.",
  },
  {
    id: "llama-cpp",
    label: "llama.cpp server",
    endpointUrl: "http://127.0.0.1:8080/v1/chat/completions",
    modelName: "qwen2.5-coder-3b-q4",
    setupHint: "Run llama.cpp server with a GGUF model and the OpenAI-compatible endpoint enabled.",
  },
  {
    id: "openai-compatible",
    label: "Generic local OpenAI-compatible",
    endpointUrl: "http://127.0.0.1:8080/v1/chat/completions",
    modelName: "qwen3-4b-q4",
    setupHint: "Use any local runtime that exposes a Chat Completions compatible endpoint.",
  },
  {
    id: "koboldcpp",
    label: "KoboldCpp",
    endpointUrl: "http://127.0.0.1:5001/v1/chat/completions",
    modelName: "qwen2.5-coder-3b-q4",
    setupHint: "Start KoboldCpp with an OpenAI-compatible API endpoint if your build supports it.",
  },
];

export const modelProfilePresets: ModelProfilePreset[] = [
  {
    id: "fast-3b",
    label: "Fast 3B coder/general",
    modelName: "qwen2.5-coder:3b",
    contextSize: 4096,
    maxOutputTokens: 1024,
    temperature: 0.2,
    note: "Best first choice for low RAM and CPU-first usage.",
  },
  {
    id: "balanced-4b-7b",
    label: "Balanced 4B/7B",
    modelName: "qwen3-4b-q4",
    contextSize: 8192,
    maxOutputTokens: 2048,
    temperature: 0.2,
    note: "Better planning and review quality when the machine can tolerate slower responses.",
  },
  {
    id: "cpu-fallback",
    label: "CPU-only fallback",
    modelName: "qwen2.5:1.5b",
    contextSize: 4096,
    maxOutputTokens: 768,
    temperature: 0.15,
    note: "Use when GPU offload is unavailable or the app feels slow.",
  },
];

export function applyRuntimePreset(
  settings: LocalModelSettings,
  preset: RuntimePreset,
): LocalModelSettings {
  return normalizeSettings({
    ...settings,
    runtime: preset.id,
    endpointUrl: preset.endpointUrl,
    modelName: preset.modelName,
    roleModelNames: createRoleModelNames(preset.modelName),
    allowExternalEndpoint: false,
  });
}

export function applyModelProfilePreset(
  settings: LocalModelSettings,
  preset: ModelProfilePreset,
): LocalModelSettings {
  return normalizeSettings({
    ...settings,
    modelName: preset.modelName,
    roleModelNames: createRoleModelNames(preset.modelName),
    contextSize: preset.contextSize,
    maxOutputTokens: preset.maxOutputTokens,
    temperature: preset.temperature,
    allowExternalEndpoint: false,
  });
}

function createRoleModelNames(defaultModel: string): LocalModelSettings["roleModelNames"] {
  return {
    router: "qwen2.5:1.5b",
    requirement_reasoner: "deepseek-r1:1.5b",
    planner: "qwen2.5:3b",
    coder: defaultModel,
    test_analyzer: "qwen2.5-coder:3b",
    reviewer: defaultModel.includes("7b") ? defaultModel : "qwen2.5-coder:7b",
    summary: "qwen2.5:3b",
  };
}
