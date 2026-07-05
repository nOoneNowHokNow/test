export type ModelRole =
  | "router"
  | "requirement_reasoner"
  | "planner"
  | "coder"
  | "test_analyzer"
  | "reviewer"
  | "summary";

export type LocalModelProfile = {
  id: string;
  label: string;
  role: ModelRole;
  defaultModel: string;
  endpointId?: string;
  maxContextTokens?: number;
  temperature?: number;
  enabled: boolean;
  fallbackRole?: ModelRole;
};

export const defaultLocalModelProfiles: LocalModelProfile[] = [
  {
    id: "qwen25-15b-router",
    label: "Qwen2.5 1.5B Router",
    role: "router",
    defaultModel: "qwen2.5:1.5b",
    maxContextTokens: 4096,
    temperature: 0,
    enabled: true,
  },
  {
    id: "deepseek-r1-15b-requirement",
    label: "DeepSeek R1 1.5B Requirement Reasoner",
    role: "requirement_reasoner",
    defaultModel: "deepseek-r1:1.5b",
    maxContextTokens: 4096,
    temperature: 0.1,
    enabled: true,
    fallbackRole: "planner",
  },
  {
    id: "qwen25-3b-planner",
    label: "Qwen2.5 3B Planner",
    role: "planner",
    defaultModel: "qwen2.5:3b",
    maxContextTokens: 8192,
    temperature: 0.15,
    enabled: true,
  },
  {
    id: "qwen25-coder-3b-coder",
    label: "Qwen2.5 Coder 3B Coder",
    role: "coder",
    defaultModel: "qwen2.5-coder:3b",
    maxContextTokens: 8192,
    temperature: 0.15,
    enabled: true,
  },
  {
    id: "qwen25-coder-3b-test-analyzer",
    label: "Qwen2.5 Coder 3B Test Analyzer",
    role: "test_analyzer",
    defaultModel: "qwen2.5-coder:3b",
    maxContextTokens: 4096,
    temperature: 0.1,
    enabled: true,
  },
  {
    id: "qwen25-coder-7b-reviewer",
    label: "Qwen2.5 Coder 7B Reviewer",
    role: "reviewer",
    defaultModel: "qwen2.5-coder:7b",
    maxContextTokens: 8192,
    temperature: 0.1,
    enabled: true,
    fallbackRole: "summary",
  },
  {
    id: "qwen25-3b-summary",
    label: "Qwen2.5 3B Summary",
    role: "summary",
    defaultModel: "qwen2.5:3b",
    maxContextTokens: 4096,
    temperature: 0.2,
    enabled: true,
  },
];

export function getDefaultProfileForRole(role: ModelRole): LocalModelProfile {
  const profile = defaultLocalModelProfiles.find((item) => item.role === role && item.enabled);
  if (!profile) {
    throw new Error(`No local model profile for role: ${role}`);
  }
  return profile;
}

export function getDefaultModelForRole(role: ModelRole): string {
  return getDefaultProfileForRole(role).defaultModel;
}
