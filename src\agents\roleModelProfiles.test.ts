import { describe, expect, it } from "vitest";
import type { LocalModelSettings } from "../types";
import type { H1ModelProfile } from "../hardware/h1ModelProfile";
import {
  createAutonomousRoleProfiles,
  recordRoleModelHealth,
  selectRoleModelProfile,
} from "./roleModelProfiles";

const settings: LocalModelSettings = {
  runtime: "ollama",
  endpointUrl: "http://127.0.0.1:11434",
  modelName: "qwen2.5:3b",
  roleModelNames: {
    planner: "qwen2.5:3b",
    coder: "qwen2.5-coder:3b",
    reviewer: "qwen2.5-coder:7b",
    summary: "qwen2.5:1.5b",
  },
  contextSize: 8192,
  temperature: 0.2,
  maxOutputTokens: 2048,
  allowExternalEndpoint: false,
  accessProfileId: "ask_for_approval",
};

describe("autonomous role model profiles", () => {
  it("creates exact local model profiles for Wave 4A roles", () => {
    const profiles = createAutonomousRoleProfiles(settings, "2026-07-04T00:00:00.000Z");

    expect(profiles.map((profile) => [profile.roleId, profile.modelId])).toEqual([
      ["chat", "qwen2.5:1.5b"],
      ["planner", "qwen2.5:3b"],
      ["coder", "qwen2.5-coder:3b"],
      ["reviewer", "qwen2.5-coder:7b"],
    ]);
    expect(profiles.every((profile) => profile.providerId === "ollama")).toBe(true);
    expect(profiles.every((profile) => profile.capabilities.localOnly)).toBe(true);
  });

  it("blocks concurrent local model generation on H1 by default", () => {
    const profiles = createAutonomousRoleProfiles(settings, "2026-07-04T00:00:00.000Z");

    const selection = selectRoleModelProfile(profiles, {
      roleId: "coder",
      activeModelJobCount: 1,
      availableMemoryMb: 12_000,
      promptTokenEstimate: 500,
      outputTokenBudget: 500,
    });

    expect(selection.status).toBe("blocked");
    expect(selection.status === "blocked" ? selection.reason : "").toMatch(/one local model generation/i);
  });

  it("blocks unavailable and over-budget model profiles deterministically", () => {
    const unavailable = recordRoleModelHealth(
      createAutonomousRoleProfiles(settings, "2026-07-04T00:00:00.000Z"),
      "reviewer",
      "unavailable",
      "model missing",
      "2026-07-04T00:01:00.000Z",
    );

    expect(
      selectRoleModelProfile(unavailable, {
        roleId: "reviewer",
        activeModelJobCount: 0,
        availableMemoryMb: 12_000,
        promptTokenEstimate: 500,
        outputTokenBudget: 500,
      }).status,
    ).toBe("blocked");

    expect(
      selectRoleModelProfile(unavailable, {
        roleId: "coder",
        activeModelJobCount: 0,
        availableMemoryMb: 12_000,
        promptTokenEstimate: 8_000,
        outputTokenBudget: 2_000,
      }).status,
    ).toBe("blocked");
  });

  it("uses provider capability metadata instead of role or model-name heuristics", () => {
    const h1ProfilesByModelId: Record<string, H1ModelProfile> = {
      "qwen2.5-coder:3b": {
        capability: {
          chat: "unsupported",
          contextLength: { known: false },
          modelId: "qwen2.5-coder:3b",
          streaming: "unsupported",
          structuredOutput: "unknown",
          tools: "unsupported",
        },
        modelId: "qwen2.5-coder:3b",
        notes: ["test metadata says this configured coder model is not chat capable"],
        resourceState: "model_recommended",
        sizeBytes: 2_000_000_000,
      },
    };
    const profiles = createAutonomousRoleProfiles(settings, "2026-07-04T00:00:00.000Z", h1ProfilesByModelId);

    const selection = selectRoleModelProfile(profiles, {
      roleId: "coder",
      activeModelJobCount: 0,
      availableMemoryMb: 12_000,
      promptTokenEstimate: 500,
      outputTokenBudget: 500,
    });

    expect(profiles.find((profile) => profile.roleId === "coder")?.capabilities.source).toBe("provider_metadata");
    expect(selection.status).toBe("blocked");
    expect(selection.status === "blocked" ? selection.reason : "").toMatch(/not chat-capable/i);
  });

  it("uses H1 resource state to block too-large and low-memory models", () => {
    const tooLargeProfiles = createAutonomousRoleProfiles(settings, "2026-07-04T00:00:00.000Z", {
      "qwen2.5-coder:3b": {
        capability: {
          chat: "supported",
          contextLength: { known: false },
          modelId: "qwen2.5-coder:3b",
          streaming: "supported",
          structuredOutput: "unknown",
          tools: "unknown",
        },
        modelId: "qwen2.5-coder:3b",
        notes: ["test resource block"],
        resourceState: "model_too_large",
        sizeBytes: 18_000_000_000,
      },
    });
    const lowMemoryProfiles = createAutonomousRoleProfiles(settings, "2026-07-04T00:00:00.000Z", {
      "qwen2.5-coder:3b": {
        capability: {
          chat: "supported",
          contextLength: { known: false },
          modelId: "qwen2.5-coder:3b",
          streaming: "supported",
          structuredOutput: "unknown",
          tools: "unknown",
        },
        modelId: "qwen2.5-coder:3b",
        notes: ["test low memory pause"],
        resourceState: "low_memory_warning",
        sizeBytes: 2_000_000_000,
      },
    });

    expect(
      selectRoleModelProfile(tooLargeProfiles, {
        roleId: "coder",
        activeModelJobCount: 0,
        availableMemoryMb: 20_000,
        promptTokenEstimate: 500,
        outputTokenBudget: 500,
      }),
    ).toMatchObject({ status: "blocked" });
    expect(
      selectRoleModelProfile(lowMemoryProfiles, {
        roleId: "coder",
        activeModelJobCount: 0,
        availableMemoryMb: 20_000,
        promptTokenEstimate: 500,
        outputTokenBudget: 500,
      }),
    ).toMatchObject({ status: "blocked" });
  });
});
