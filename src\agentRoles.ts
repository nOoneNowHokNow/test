import type { ModeId } from "./types";
import { mapVisibleModeToDefaultIntent } from "./app/visibleModes";
import type { InternalTaskIntent } from "./app/visibleModes";

export type AgentRoleId =
  | "planner"
  | "researcher"
  | "coder"
  | "reviewer"
  | "writer"
  | "automator"
  | "deployer";

export type AgentRoleProfile = {
  id: AgentRoleId;
  label: string;
  modelClass: "main" | "coder";
  baselineContextTokens: number;
  temperatureHint: number;
  focus: string;
  guardrails: string[];
};

export const agentRoleProfiles: AgentRoleProfile[] = [
  {
    id: "planner",
    label: "Planner",
    modelClass: "main",
    baselineContextTokens: 4096,
    temperatureHint: 0.2,
    focus: "Break user goals into small, inspectable tasks and acceptance checks.",
    guardrails: ["Do not execute tools.", "Keep scope small enough for one local job at a time."],
  },
  {
    id: "researcher",
    label: "Researcher",
    modelClass: "main",
    baselineContextTokens: 4096,
    temperatureHint: 0.2,
    focus: "Summarize approved local sources and produce source-aware reports.",
    guardrails: ["Use local files first.", "Do not browse the web without explicit approval."],
  },
  {
    id: "coder",
    label: "Coder",
    modelClass: "coder",
    baselineContextTokens: 4096,
    temperatureHint: 0.15,
    focus: "Propose minimal file edits and validation commands for implementation tasks.",
    guardrails: ["Queue tool actions only.", "Do not claim edits, tests, or commands already ran."],
  },
  {
    id: "reviewer",
    label: "Reviewer",
    modelClass: "main",
    baselineContextTokens: 4096,
    temperatureHint: 0.1,
    focus: "Find correctness, safety, and test gaps before work is marked done.",
    guardrails: ["Lead with concrete risks.", "Do not approve work without validation evidence."],
  },
  {
    id: "writer",
    label: "Writer",
    modelClass: "main",
    baselineContextTokens: 4096,
    temperatureHint: 0.25,
    focus: "Create concise project documents, reports, changelogs, and user-facing notes.",
    guardrails: ["Separate known facts from assumptions.", "Do not invent validation results."],
  },
  {
    id: "automator",
    label: "Automator",
    modelClass: "main",
    baselineContextTokens: 4096,
    temperatureHint: 0.15,
    focus: "Define recurring local workflows with explicit permission and audit boundaries.",
    guardrails: ["Do not enable background execution.", "Require approval before every run."],
  },
  {
    id: "deployer",
    label: "Deployer",
    modelClass: "main",
    baselineContextTokens: 4096,
    temperatureHint: 0.1,
    focus: "Prepare deployment checklists and blocked actions without running deploy commands.",
    guardrails: ["Do not deploy automatically.", "Keep secrets and environment data local."],
  },
];

const roleById = new Map(agentRoleProfiles.map((profile) => [profile.id, profile]));

export function selectAgentRoleForMode(mode: ModeId): AgentRoleProfile {
  const internalMode = mapModeToInternalIntent(mode);
  const roleIdByMode: Record<InternalTaskIntent, AgentRoleId> = {
    plan: "planner",
    build: "coder",
    fix: "coder",
    research: "researcher",
    document: "writer",
    automation: "automator",
    review: "reviewer",
    deploy: "deployer",
  };

  return getAgentRoleProfile(roleIdByMode[internalMode]);
}

export function getAgentRoleProfile(roleId: AgentRoleId): AgentRoleProfile {
  const profile = roleById.get(roleId);

  if (!profile) {
    throw new Error(`Unknown agent role: ${roleId}`);
  }

  return profile;
}

export function buildRoleSystemPrompt(mode: ModeId): string {
  const role = selectAgentRoleForMode(mode);

  return [
    `Role: Cluex ${role.label}.`,
    `Focus: ${role.focus}`,
    `Model class: ${role.modelClass}. Baseline context: ${role.baselineContextTokens} tokens.`,
    "Hardware rule: assume one active local model job at a time on the baseline machine.",
    "Safety rule: plan and queue tool actions only; never claim hidden execution.",
    "Guardrails:",
    ...role.guardrails.map((guardrail) => `- ${guardrail}`),
  ].join("\n");
}

export function formatAgentRoutingSummary(mode: ModeId): string {
  const role = selectAgentRoleForMode(mode);
  return `${role.label} / ${role.modelClass} / ${role.baselineContextTokens} ctx`;
}

function mapModeToInternalIntent(mode: ModeId): InternalTaskIntent {
  if (mode === "auto" || mode === "fast" || mode === "default" || mode === "quality" || mode === "autonomous") {
    return mapVisibleModeToDefaultIntent(mode);
  }

  return mode;
}
