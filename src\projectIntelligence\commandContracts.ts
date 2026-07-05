import type { CommandKind, CommandPolicyResult, CommandRisk } from "../types";
import type { CommandProposal, EnvironmentPolicy, ProjectRootResolution, ValidationPlan } from "./types";
import { isPathInsideOrEqual, normalizeProjectPath } from "./path";

const shellOperatorPatterns = [/&&/, /\|\|/, /;/, /\|/, />>?/, /</, /`/, /\$\(/];
const validationExecutables = new Set(["npm", "pnpm", "yarn", "bun", "cargo", "python", "pytest"]);
const readOnlyGit = new Set(["git status", "git diff"]);

export type StructuredCommandInput = {
  id: string;
  runId: string;
  projectId: string;
  source: CommandProposal["source"];
  command?: string;
  executable?: string;
  argv?: string[];
  cwd: string;
  rootResolution: ProjectRootResolution;
  validationPlan?: ValidationPlan;
  timeoutMs?: number;
  maxOutputBytes?: number;
};

export function parseCommandToArgv(command: string): { ok: true; executable: string; argv: string[] } | { ok: false; reason: string } {
  const normalized = command.trim();
  if (!normalized) return { ok: false, reason: "Command is empty." };
  if (shellOperatorPatterns.some((pattern) => pattern.test(normalized))) {
    return { ok: false, reason: "Command contains shell chaining, piping, redirection, or substitution." };
  }
  if (/^(powershell|powershell\.exe)\s+/i.test(normalized) || /^cmd\s+\/c\b/i.test(normalized)) {
    return { ok: false, reason: "Command attempts to invoke an unrestricted shell." };
  }
  const parts = normalized.split(/\s+/);
  const executable = parts[0];
  if (!executable) return { ok: false, reason: "Command is empty." };
  return { ok: true, executable, argv: parts.slice(1) };
}

export function buildCommandProposal(input: StructuredCommandInput): CommandProposal {
  const parsed = input.executable
    ? { ok: true as const, executable: input.executable.trim(), argv: input.argv ?? [] }
    : parseCommandToArgv(input.command ?? "");
  const createdAt = new Date().toISOString();
  const environmentPolicy: EnvironmentPolicy = {
    inheritSafeEnvironment: true,
    exposedVariables: [],
    blockedVariables: ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "HF_TOKEN", "GITHUB_TOKEN", "NPM_TOKEN"],
  };

  if (!parsed.ok) {
    return proposal(input, {
      executable: "",
      argv: [],
      command: input.command ?? "",
      kind: "unknown",
      riskClass: "high",
      riskReasons: [parsed.reason],
      grounding: [],
      requiresApproval: true,
      blocked: true,
      environmentPolicy,
      createdAt,
    });
  }

  const command = input.command ?? [parsed.executable, ...parsed.argv].join(" ");
  const policy = classifyStructuredCommand({
    executable: parsed.executable,
    argv: parsed.argv,
    command,
    cwd: input.cwd,
    rootResolution: input.rootResolution,
    validationPlan: input.validationPlan,
  });

  return proposal(input, {
    executable: parsed.executable,
    argv: parsed.argv,
    command,
    kind: policy.kind,
    riskClass: policy.risk,
    riskReasons: policy.reasons,
    grounding: policy.grounding,
    requiresApproval: policy.requiresExplicitApproval,
    blocked: policy.blockedByDefault,
    environmentPolicy,
    createdAt,
  });
}

export function classifyStructuredCommand(input: {
  executable: string;
  argv: string[];
  command: string;
  cwd: string;
  rootResolution: ProjectRootResolution;
  validationPlan?: ValidationPlan;
}): CommandPolicyResult & { grounding: string[] } {
  const executable = input.executable.toLowerCase();
  const normalizedCommand = [input.executable, ...input.argv].join(" ").trim();
  const lower = normalizedCommand.toLowerCase();
  const reasons: string[] = [];
  const grounding: string[] = [];

  if (!isPathInsideOrEqual(input.rootResolution.workspaceRoot, normalizeProjectPath(input.cwd))) {
    return result("unknown", "high", true, ["Command cwd is outside the approved workspace root."], grounding);
  }
  if (input.rootResolution.toolRoot && isPathInsideOrEqual(input.rootResolution.toolRoot, normalizeProjectPath(input.cwd))) {
    return result("unknown", "high", true, ["Command cwd is inside the Cluex tool root."], grounding);
  }
  if (!input.executable.trim() || /[\\/]/.test(input.executable)) {
    return result("unknown", "high", true, ["Executable must be a simple program name, not a path or shell string."], grounding);
  }
  if (shellOperatorPatterns.some((pattern) => pattern.test(normalizedCommand))) {
    return result("unknown", "high", true, ["Command contains shell chaining, piping, redirection, or substitution."], grounding);
  }

  const groundedValidation = input.validationPlan?.commands.find(
    (candidate) =>
      candidate.executable.toLowerCase() === executable &&
      candidate.argv.join(" ").toLowerCase() === input.argv.join(" ").toLowerCase() &&
      isPathInsideOrEqual(input.rootResolution.workspaceRoot, candidate.cwd),
  );
  if (groundedValidation) {
    grounding.push(...groundedValidation.groundedFrom);
    return result("validation", "low", false, [`Grounded validation command: ${groundedValidation.reason}`], grounding);
  }

  if (readOnlyGit.has(lower)) {
    grounding.push("read-only git allowlist");
    return result("read_only_git", "low", false, ["Read-only git inspection command."], grounding);
  }
  if (lower.startsWith("git push") || (executable === "git" && input.argv[0] && !["status", "diff"].includes(input.argv[0].toLowerCase()))) {
    return result("git_write", "high", true, ["Git command may modify repository state."], grounding);
  }
  if (/(install|add)/i.test(input.argv.join(" ")) && ["npm", "pnpm", "yarn", "bun", "pip", "uv", "cargo"].includes(executable)) {
    return result("package_install", "high", true, ["Package installation changes dependencies and may use the network."], grounding);
  }
  if (["curl", "wget", "http", "httpie", "iwr", "invoke-webrequest", "invoke-restmethod"].includes(executable)) {
    return result("network", "high", true, ["Command may contact external network resources."], grounding);
  }
  if (lower.includes("deploy")) {
    return result("deploy", "critical", true, ["Deploy commands can create external side effects."], grounding);
  }
  if (lower.includes("migrate") || lower.includes("migration")) {
    return result("database_migration", "high", true, ["Database migrations can permanently change data shape."], grounding);
  }
  if (/^(rm|rmdir|del|remove-item|format|shutdown)$/.test(executable) || lower.includes("git reset") || lower.includes("git clean")) {
    return result("destructive", "critical", true, ["Command matches destructive file, system, or repository patterns."], grounding);
  }

  if (validationExecutables.has(executable) && looksLikeKnownValidation(executable, input.argv)) {
    return result("validation", "medium", true, ["Validation-like command is not grounded in a manifest plan."], grounding);
  }

  reasons.push("Unknown command is not grounded in validation discovery and fails closed.");
  return result("unknown", "high", true, reasons, grounding);
}

export function commandPolicyResultFromProposal(proposal: CommandProposal): CommandPolicyResult {
  return {
    kind: proposal.kind,
    risk: proposal.riskClass,
    allowedInApproveForMe: proposal.kind === "validation" && proposal.riskClass === "low" && !proposal.blocked,
    requiresExplicitApproval: proposal.requiresApproval,
    blockedByDefault: proposal.blocked,
    reasons: proposal.riskReasons,
  };
}

function proposal(
  input: StructuredCommandInput,
  details: {
    executable: string;
    argv: string[];
    command: string;
    environmentPolicy: EnvironmentPolicy;
    kind: CommandKind;
    riskClass: CommandRisk;
    riskReasons: string[];
    grounding: string[];
    requiresApproval: boolean;
    blocked: boolean;
    createdAt: string;
  },
): CommandProposal {
  return {
    id: input.id,
    runId: input.runId,
    projectId: input.projectId,
    source: input.source,
    executable: details.executable,
    argv: details.argv,
    command: details.command,
    cwd: normalizeProjectPath(input.cwd),
    environmentPolicy: details.environmentPolicy,
    timeoutMs: input.timeoutMs ?? 120_000,
    maxOutputBytes: input.maxOutputBytes ?? 64_000,
    riskClass: details.riskClass,
    riskReasons: details.riskReasons,
    kind: details.kind,
    grounding: details.grounding,
    requiresApproval: details.requiresApproval,
    blocked: details.blocked,
    createdAt: details.createdAt,
  };
}

function result(
  kind: CommandKind,
  risk: CommandRisk,
  blockedByDefault: boolean,
  reasons: string[],
  grounding: string[],
): CommandPolicyResult & { grounding: string[] } {
  return {
    kind,
    risk,
    allowedInApproveForMe: risk === "low" && !blockedByDefault,
    requiresExplicitApproval: risk !== "low" || blockedByDefault,
    blockedByDefault,
    reasons,
    grounding,
  };
}

function looksLikeKnownValidation(executable: string, argv: string[]): boolean {
  const joined = argv.join(" ").toLowerCase();
  if (executable === "npm") return joined === "test" || joined.startsWith("run build") || joined.startsWith("run lint") || joined.startsWith("run typecheck");
  if (["pnpm", "yarn", "bun"].includes(executable)) return joined === "test" || joined.startsWith("run ");
  if (executable === "cargo") return argv[0]?.toLowerCase() === "check" || argv[0]?.toLowerCase() === "test";
  if (executable === "python") return joined.includes("pytest");
  return executable === "pytest";
}
