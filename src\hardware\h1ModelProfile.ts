import type { OllamaModelCapabilities, OllamaModelMetadata } from "../ollamaProvider";

export type H1ModelResourceState =
  | "model_recommended"
  | "model_may_be_slow"
  | "low_memory_warning"
  | "model_too_large";

export type H1ModelProfile = {
  capability: OllamaModelCapabilities;
  duplicateOfDigest?: string;
  modelId: string;
  notes: string[];
  resourceState: H1ModelResourceState;
  sizeBytes?: number;
};

export type H1MemoryInput = {
  freeRamBytes: number;
  modelSizeBytes?: number;
  totalRamBytes: number;
};

const EMBEDDING_ONLY_FAMILIES = new Set(["nomic-bert", "bert", "minilm"]);
const MIN_REMAINING_RAM_BYTES = 2 * 1024 * 1024 * 1024;

export function deriveOllamaModelCapabilities(model: OllamaModelMetadata): OllamaModelCapabilities {
  const family = model.details?.family?.toLowerCase();
  const isEmbeddingOnly = Boolean(family && EMBEDDING_ONLY_FAMILIES.has(family));
  return {
    chat: isEmbeddingOnly ? "unsupported" : "supported",
    contextLength: { known: false },
    modelId: model.id,
    streaming: isEmbeddingOnly ? "unsupported" : "supported",
    structuredOutput: "unknown",
    tools: isEmbeddingOnly ? "unsupported" : "unknown",
  };
}

export function buildH1ModelProfile(model: OllamaModelMetadata, input: H1MemoryInput): H1ModelProfile {
  const capability = deriveOllamaModelCapabilities(model);
  const resourceState = classifyH1ModelResource(input);
  const notes: string[] = [];
  if (capability.chat === "unsupported") {
    notes.push("Model metadata indicates embedding-only capability; exclude from chat and coding benchmarks.");
  }
  if (resourceState === "model_too_large") {
    notes.push("Estimated model size leaves too little RAM headroom for Cluex and Windows.");
  } else if (resourceState === "low_memory_warning") {
    notes.push("Free RAM is low; keep one active generation and allow cancellation.");
  } else if (resourceState === "model_may_be_slow") {
    notes.push("Model should run on H1 but may be slow on CPU or limited GPU acceleration.");
  }

  return {
    capability,
    duplicateOfDigest: model.digest,
    modelId: model.id,
    notes,
    resourceState,
    sizeBytes: model.sizeBytes,
  };
}

export function classifyH1ModelResource(input: H1MemoryInput): H1ModelResourceState {
  const modelSize = input.modelSizeBytes ?? 0;
  if (modelSize > 0 && modelSize + MIN_REMAINING_RAM_BYTES > input.totalRamBytes) {
    return "model_too_large";
  }
  if (input.freeRamBytes < MIN_REMAINING_RAM_BYTES) {
    return "low_memory_warning";
  }
  if (modelSize > 0 && modelSize > input.totalRamBytes * 0.25) {
    return "model_may_be_slow";
  }
  return "model_recommended";
}

export function distinctChatCapableModels(models: OllamaModelMetadata[]): OllamaModelMetadata[] {
  const seenDigests = new Set<string>();
  const result: OllamaModelMetadata[] = [];
  for (const model of models) {
    const capabilities = deriveOllamaModelCapabilities(model);
    if (capabilities.chat !== "supported") continue;
    const key = model.digest || model.id;
    if (seenDigests.has(key)) continue;
    seenDigests.add(key);
    result.push(model);
  }
  return result;
}
