import type { LocalModelRoleProfileSettings, LocalModelSettings, RuntimeType } from "../types";
import type { H1ModelProfile, H1ModelResourceState } from "../hardware/h1ModelProfile";

export type AutonomousRoleId = "chat" | "planner" | "coder" | "reviewer";

export type RoleModelHealthState = "unknown" | "available" | "degraded" | "unavailable";

export type RoleModelCapabilityMetadata = {
  coding: "unknown" | "unsupported" | "supported";
  planning: "unknown" | "unsupported" | "supported";
  reviewing: "unknown" | "unsupported" | "supported";
  chat: "unsupported" | "supported";
  localOnly: boolean;
  estimatedMemoryMb: number;
  source: "provider_metadata" | "fallback_estimate";
};

export type AutonomousRoleModelProfile = {
  roleId: AutonomousRoleId;
  providerId: RuntimeType;
  endpointUrl: string;
  modelId: string;
  displayName: string;
  enabled: boolean;
  contextLimit: number;
  outputLimit: number;
  temperature: number;
  firstTokenTimeoutMs: number;
  totalTimeoutMs: number;
  maxAttempts: number;
  memoryClass: "small" | "medium" | "large";
  capabilities: RoleModelCapabilityMetadata;
  resourceState: H1ModelResourceState;
  lastHealthState: RoleModelHealthState;
  lastHealthMessage?: string;
  updatedAt: string;
};

export type RoleModelRequest = {
  roleId: AutonomousRoleId;
  promptTokenEstimate: number;
  outputTokenBudget: number;
  activeModelJobCount: number;
  availableMemoryMb: number;
};

export type RoleModelSelection =
  | {
      status: "selected";
      profile: AutonomousRoleModelProfile;
    }
  | {
      status: "blocked";
      reason: string;
      profile?: AutonomousRoleModelProfile;
    };

const ROLE_TO_LEGACY_MODEL_NAME: Record<AutonomousRoleId, keyof NonNullable<LocalModelSettings["roleModelNames"]>> = {
  chat: "summary",
  planner: "planner",
  coder: "coder",
  reviewer: "reviewer",
};

const ROLE_MEMORY_CLASS: Record<AutonomousRoleId, AutonomousRoleModelProfile["memoryClass"]> = {
  chat: "small",
  planner: "medium",
  coder: "medium",
  reviewer: "large",
};

export function createAutonomousRoleProfiles(
  settings: LocalModelSettings,
  nowIso: string,
  h1ProfilesByModelId: Record<string, H1ModelProfile> = {},
): AutonomousRoleModelProfile[] {
  return (["chat", "planner", "coder", "reviewer"] as const).map((roleId) => {
    const explicit = settings.roleProfiles?.find((profile) => profile.roleId === roleId);
    const legacyModelName = settings.roleModelNames?.[ROLE_TO_LEGACY_MODEL_NAME[roleId]];
    const modelId = explicit?.modelId?.trim() || legacyModelName?.trim() || settings.modelName.trim();
    const contextLimit = clampProfileNumber(explicit?.contextLimit, 1024, 32768, settings.contextSize);
    const outputLimit = clampProfileNumber(explicit?.outputLimit, 128, 8192, settings.maxOutputTokens);
    const memoryClass = explicit?.memoryClass ?? ROLE_MEMORY_CLASS[roleId];

    const h1Profile = h1ProfilesByModelId[modelId];
    return {
      roleId,
      providerId: explicit?.providerId ?? settings.runtime,
      endpointUrl: explicit?.endpointUrl?.trim() || settings.endpointUrl,
      modelId,
      displayName: `${roleId}:${modelId}`,
      enabled: explicit?.enabled !== false,
      contextLimit,
      outputLimit,
      temperature: clampProfileNumber(explicit?.temperature, 0, 2, settings.temperature),
      firstTokenTimeoutMs: clampProfileNumber(explicit?.firstTokenTimeoutMs, 1_000, 120_000, 30_000),
      totalTimeoutMs: clampProfileNumber(explicit?.totalTimeoutMs, 5_000, 600_000, roleId === "coder" ? 240_000 : 180_000),
      maxAttempts: clampProfileNumber(explicit?.maxAttempts, 1, 5, roleId === "coder" ? 2 : 1),
      memoryClass,
      capabilities: capabilitiesFromH1Profile(h1Profile, memoryClass),
      resourceState: h1Profile?.resourceState ?? "model_may_be_slow",
      lastHealthState: explicit?.lastHealthState ?? "unknown",
      lastHealthMessage: explicit?.lastHealthMessage,
      updatedAt: explicit?.updatedAt ?? nowIso,
    };
  });
}

export function selectRoleModelProfile(
  profiles: AutonomousRoleModelProfile[],
  request: RoleModelRequest,
): RoleModelSelection {
  const profile = profiles.find((item) => item.roleId === request.roleId);
  if (!profile) {
    return { status: "blocked", reason: `No local model profile is configured for ${request.roleId}.` };
  }

  if (!profile.enabled) {
    return { status: "blocked", reason: `${request.roleId} model profile is disabled.`, profile };
  }

  if (profile.lastHealthState === "unavailable") {
    return {
      status: "blocked",
      reason: `${request.roleId} model ${profile.modelId} is unavailable: ${profile.lastHealthMessage ?? "health check failed"}.`,
      profile,
    };
  }

  if (request.activeModelJobCount > 0) {
    return {
      status: "blocked",
      reason: "H1 scheduler allows one local model generation at a time.",
      profile,
    };
  }

  if (request.promptTokenEstimate + request.outputTokenBudget > profile.contextLimit) {
    return {
      status: "blocked",
      reason: `${request.roleId} request exceeds ${profile.modelId} context limit.`,
      profile,
    };
  }

  if (profile.capabilities.chat !== "supported") {
    return {
      status: "blocked",
      reason: `${profile.modelId} is not chat-capable according to provider metadata.`,
      profile,
    };
  }

  if (profile.resourceState === "model_too_large") {
    return {
      status: "blocked",
      reason: `${profile.modelId} is blocked by H1 resource policy: model_too_large.`,
      profile,
    };
  }

  if (profile.resourceState === "low_memory_warning") {
    return {
      status: "blocked",
      reason: `${profile.modelId} is paused by H1 resource policy: low_memory_warning.`,
      profile,
    };
  }

  const requiredMemory = profile.capabilities.estimatedMemoryMb;
  if (request.availableMemoryMb > 0 && request.availableMemoryMb < requiredMemory) {
    return {
      status: "blocked",
      reason: `${profile.modelId} needs about ${requiredMemory} MB free memory.`,
      profile,
    };
  }

  return { status: "selected", profile };
}

export function recordRoleModelHealth(
  profiles: AutonomousRoleModelProfile[],
  roleId: AutonomousRoleId,
  state: RoleModelHealthState,
  message: string | undefined,
  nowIso: string,
): AutonomousRoleModelProfile[] {
  return profiles.map((profile) =>
    profile.roleId === roleId
      ? {
          ...profile,
          lastHealthState: state,
          lastHealthMessage: message,
          updatedAt: nowIso,
        }
      : profile,
  );
}

function capabilitiesFromH1Profile(
  profile: H1ModelProfile | undefined,
  memoryClass: AutonomousRoleModelProfile["memoryClass"],
): RoleModelCapabilityMetadata {
  if (profile) {
    return {
      coding: "unknown",
      planning: "unknown",
      reviewing: "unknown",
      chat: profile.capability.chat,
      localOnly: true,
      estimatedMemoryMb: profile.sizeBytes ? Math.ceil(profile.sizeBytes / 1024 / 1024) : fallbackMemoryEstimate(memoryClass),
      source: "provider_metadata",
    };
  }

  return {
    coding: "unknown",
    planning: "unknown",
    reviewing: "unknown",
    chat: "supported",
    localOnly: true,
    estimatedMemoryMb: fallbackMemoryEstimate(memoryClass),
    source: "fallback_estimate",
  };
}

function fallbackMemoryEstimate(memoryClass: AutonomousRoleModelProfile["memoryClass"]): number {
  return memoryClass === "large" ? 7_000 : memoryClass === "medium" ? 4_500 : 2_500;
}

function clampProfileNumber(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, value));
}
