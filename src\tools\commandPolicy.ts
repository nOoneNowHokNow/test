export type CommandKind =
  | "validation"
  | "read_only_git"
  | "git_write"
  | "package_install"
  | "network"
  | "destructive"
  | "deploy"
  | "database_migration"
  | "unknown";

export type CommandRisk = "low" | "medium" | "high" | "critical";

export type CommandPolicyResult = {
  kind: CommandKind;
  risk: CommandRisk;
  allowedInApproveForMe: boolean;
  requiresExplicitApproval: boolean;
  blockedByDefault: boolean;
  reasons: string[];
};

const validationCommands = new Set([
  "npm test",
  "npm run build",
  "npm run lint",
  "npm run typecheck",
  "pnpm test",
  "pnpm run build",
  "pnpm run lint",
  "pnpm run typecheck",
  "yarn test",
  "yarn run build",
  "yarn run lint",
  "yarn run typecheck",
  "bun test",
  "bun run build",
  "bun run lint",
  "bun run typecheck",
  "cargo check",
  "cargo test",
  "python -m pytest",
  "pytest",
  "git status",
  "git diff",
]);

const shellOperatorPatterns = [/&&/, /\|\|/, /;/, /\|/, />>?/, /</, /`/, /\$\(/];
const packageInstallPatterns = [
  /\b(npm|pnpm|yarn)\s+(install|add)\b/i,
  /\bbun\s+add\b/i,
  /\b(pip|uv)\s+install\b/i,
  /\bcargo\s+add\b/i,
];
const networkPatterns = [/\b(curl|wget|httpie|Invoke-WebRequest|iwr|Invoke-RestMethod)\b/i];
const destructivePatterns = [
  /\bgit\s+reset\b/i,
  /\bgit\s+clean\b/i,
  /\bgit\s+push\s+--force\b/i,
  /\brm\b/i,
  /\brmdir\b/i,
  /\bdel\b/i,
  /\bRemove-Item\b/i,
  /\bformat(\.com|\.exe)?\b/i,
  /\bshutdown(\.exe)?\b/i,
  /\breg\s+delete\b/i,
];
const deployPatterns = [/\bdeploy\b/i, /\b(vercel|netlify|wrangler)\s+deploy\b/i];
const migrationPatterns = [/\b(migrate|migration)\b/i];

export function classifyCommand(command: string): CommandPolicyResult {
  const normalized = command.trim();
  const lower = normalized.toLowerCase();
  const reasons: string[] = [];

  if (!normalized) {
    return result("unknown", "high", true, ["Command is empty."]);
  }

  if (shellOperatorPatterns.some((pattern) => pattern.test(normalized))) {
    reasons.push("Command contains shell chaining, piping, redirection, or substitution.");
    return result("unknown", "high", true, reasons);
  }

  if (/^(powershell|powershell\.exe)\s+/i.test(normalized) || /^cmd\s+\/c\b/i.test(normalized)) {
    return result("unknown", "high", true, ["Command attempts to invoke an unrestricted shell."]);
  }

  if (destructivePatterns.some((pattern) => pattern.test(normalized))) {
    return result("destructive", "critical", true, [
      "Command matches destructive file, system, or repository patterns.",
    ]);
  }

  if (/^git\s+push\b/i.test(normalized)) {
    return result("git_write", "high", true, ["Git push can modify remote repository state."]);
  }

  if (deployPatterns.some((pattern) => pattern.test(normalized))) {
    return result("deploy", "critical", true, ["Deploy commands can create external side effects."]);
  }

  if (migrationPatterns.some((pattern) => pattern.test(normalized))) {
    return result("database_migration", "high", true, [
      "Database migrations can permanently change data shape.",
    ]);
  }

  if (packageInstallPatterns.some((pattern) => pattern.test(normalized))) {
    return result("package_install", "high", true, [
      "Package installation changes dependencies and may use the network.",
    ]);
  }

  if (networkPatterns.some((pattern) => pattern.test(normalized))) {
    return result("network", "high", true, ["Command may contact external network resources."]);
  }

  if (lower === "git status" || lower === "git diff") {
    return result("read_only_git", "low", false, ["Read-only git inspection command."]);
  }

  if (/^git\s+/i.test(normalized)) {
    return result("git_write", "high", true, ["Git command may modify repository state."]);
  }

  if (validationCommands.has(lower)) {
    return result("validation", "low", false, ["Known local validation command."]);
  }

  return result("unknown", "high", true, ["Command is not grounded in validation discovery and fails closed."]);
}

export function isValidationCommand(command: string): boolean {
  return classifyCommand(command).kind === "validation";
}

function result(
  kind: CommandKind,
  risk: CommandRisk,
  blockedByDefault: boolean,
  reasons: string[],
): CommandPolicyResult {
  return {
    kind,
    risk,
    allowedInApproveForMe: risk === "low" && !blockedByDefault,
    requiresExplicitApproval: risk !== "low" || blockedByDefault,
    blockedByDefault,
    reasons,
  };
}
