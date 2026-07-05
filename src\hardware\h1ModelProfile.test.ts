import { describe, expect, it } from "vitest";
import {
  buildH1ModelProfile,
  classifyH1ModelResource,
  deriveOllamaModelCapabilities,
  distinctChatCapableModels,
} from "./h1ModelProfile";
import type { OllamaModelMetadata } from "../ollamaProvider";

describe("H1 model profile", () => {
  it("rejects embedding-only models by actual metadata instead of tag name", () => {
    const model = modelMetadata("nomic-embed-text:latest", "nomic-bert", "digest-embed");

    expect(deriveOllamaModelCapabilities(model)).toMatchObject({
      chat: "unsupported",
      streaming: "unsupported",
      tools: "unsupported",
    });
  });

  it("keeps chat-capable models eligible even when their tag does not contain coder", () => {
    const model = modelMetadata("gemma3:4b", "gemma3", "digest-gemma");

    expect(deriveOllamaModelCapabilities(model)).toMatchObject({
      chat: "supported",
      streaming: "supported",
    });
  });

  it("deduplicates installed chat models by digest", () => {
    const models = [
      modelMetadata("qwen2.5-coder:3b", "qwen2", "same"),
      modelMetadata("qwen2.5-coder:7b", "qwen2", "same"),
      modelMetadata("qwen3:4b", "qwen3", "other"),
      modelMetadata("nomic-embed-text:latest", "nomic-bert", "embed"),
    ];

    expect(distinctChatCapableModels(models).map((model) => model.id)).toEqual([
      "qwen2.5-coder:3b",
      "qwen3:4b",
    ]);
  });

  it("classifies H1 memory states deterministically", () => {
    expect(classifyH1ModelResource({
      freeRamBytes: 1_000_000_000,
      modelSizeBytes: 2_000_000_000,
      totalRamBytes: 16_000_000_000,
    })).toBe("low_memory_warning");
    expect(classifyH1ModelResource({
      freeRamBytes: 8_000_000_000,
      modelSizeBytes: 15_000_000_000,
      totalRamBytes: 16_000_000_000,
    })).toBe("model_too_large");
    expect(buildH1ModelProfile(modelMetadata("qwen3:4b", "qwen3", "qwen3"), {
      freeRamBytes: 8_000_000_000,
      modelSizeBytes: 4_500_000_000,
      totalRamBytes: 16_000_000_000,
    }).resourceState).toBe("model_may_be_slow");
  });
});

function modelMetadata(id: string, family: string, digest: string): OllamaModelMetadata {
  return {
    details: { family, quantizationLevel: "Q4_K_M", parameterSize: "4B" },
    digest,
    id,
    name: id,
    sizeBytes: 3_000_000_000,
  };
}
