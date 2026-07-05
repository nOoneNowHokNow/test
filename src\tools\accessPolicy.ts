import type { AccessProfileId } from "../types";
import { classifyCommand } from "./commandPolicy";

export type { AccessProfileId };

export type RiskLevel = "low" | "medium" | "high" | "critical";

export type ActionCapability =
  | "safe_ui"
  | "read_project_file"
  | "write_project_file"
  | "delete_project_file"
  | "run_validation_command"
  | "run_arbitrary_command"
  | "use_network"
  | "git_read"
  | "git_write"
  | "package_install"
  | "database_migration"
  | "deploy"
  | "write_outside_project";

export type PermissionDecision = {
  decision: "allow" | "ask" | "block";
  risk: RiskLevel;
  reasons: string[];
  requiredApprovalLabel?: string;
};

export type PermissionRequest = {
  capability: ActionCapability;
  risk?: RiskLevel;
  command?: string;
  path?: string;
  cwd?: string;
  hasDiffPreview?: boolean;
  finalConfirmation?: boolean;
  localOnly?: boolean;
  irreversible?: boolean;
  reason?: string;
};

export type AccessProfile = {
  id: AccessProfileId;
  label: string;
  description: string;
};

export const accessProfiles: AccessProfile[] = [
  {
    id: "ask_for_approval",
    label: "Ask for approval",
    description: "Ask before file writes, commands, network, git writes, database migrations, and deploys.",
  },
  {
    id: "approve_for_me",
    label: "Approve for me",
    description: "Allow low-risk local reads and validation commands, ask for risky actions.",
  },
  {
    id: "full_access",
    label: "Full access",
    description:
      "Broad local execution inside the active project folder. Outside-project, irreversible, external, and deploy actions still ask or warn.",
  },
];

export function getDefaultAccessProfileId(): AccessProfileId {
  return "approve_for_me";
}

export function classifyCommandPermission(command: string): PermissionRequest {
  const policy = classifyCommand(command);
  const reason = policy.reasons.join(" ");

  if (policy.kind === "destructive") {
    return {
      capability: command.toLowerCase().includes("git") ? "git_write" : "delete_project_file",
      command,
      risk: "critical",
      irreversible: true,
      reason,
    };
  }

  if (policy.kind === "deploy") {
    return {
      capability: "deploy",
      command,
      risk: "critical",
      reason,
    };
  }

  if (policy.kind === "database_migration") {
    return {
      capability: "database_migration",
      command,
      risk: "high",
      reason,
    };
  }

  if (policy.kind === "package_install") {
    return {
      capability: "package_install",
      command,
      risk: "high",
      reason,
    };
  }

  if (policy.kind === "network") {
    return {
      capability: "use_network",
      command,
      risk: "high",
      reason,
    };
  }

  if (policy.kind === "read_only_git") {
    return {
      capability: "git_read",
      command,
      risk: "low",
      reason,
    };
  }

  if (policy.kind === "git_write") {
    return {
      capability: "git_write",
      command,
      risk: "high",
      reason,
    };
  }

  if (policy.kind === "validation") {
    return {
      capability: "run_validation_command",
      command,
      risk: "low",
      reason,
    };
  }

  return {
    capability: "run_arbitrary_command",
    command,
    risk: policy.risk,
    reason,
  };
}

export function getPermissionDecision(
  profileId: AccessProfileId,
  request: PermissionRequest,
): PermissionDecision {
  const risk = request.risk ?? defaultRiskForCapability(request.capability);
  const reasons = [request.reason ?? reasonForCapability(request.capability)];

  if (request.irreversible) {
    reasons.push("Irreversible action requires explicit approval.");
  }

  if (request.capability === "write_outside_project") {
    return askOrBlock(profileId, risk, [...reasons, "Target is outside the active project root."], {
      blockInAskMode: true,
      approvalLabel: "Approve outside-project write",
    });
  }

  if (request.capability === "run_arbitrary_command") {
    return {
      decision: "block",
      risk,
      reasons: [...reasons, "Unknown commands must be grounded by manifest-based validation discovery."],
    };
  }

  if (risk === "critical") {
    return askOrBlock(profileId, risk, reasons, {
      blockInAskMode: profileId !== "full_access",
      approvalLabel: approvalLabelFor(request.capability),
    });
  }

  if (profileId === "ask_for_approval") {
    if (request.capability === "safe_ui") {
      return allow(risk, reasons);
    }

    return ask(risk, reasons, approvalLabelFor(request.capability));
  }

  if (profileId === "approve_for_me") {
    if (
      request.capability === "safe_ui" ||
      request.capability === "read_project_file" ||
      request.capability === "git_read" ||
      request.capability === "run_validation_command"
    ) {
      return allow(risk, reasons);
    }

    if (
      request.capability === "write_project_file" &&
      request.hasDiffPreview &&
      request.finalConfirmation &&
      risk === "low"
    ) {
      return allow(risk, [...reasons, "Low-risk write has diff preview and final confirmation."]);
    }

    return ask(risk, reasons, approvalLabelFor(request.capability));
  }

  if (request.capability === "deploy" || request.capability === "database_migration") {
    return ask(risk, reasons, approvalLabelFor(request.capability));
  }

  if (request.capability === "use_network" && request.localOnly !== true) {
    return ask(risk, reasons, "Approve network access");
  }

  if (request.capability === "git_write" && risk !== "low") {
    return ask(risk, reasons, "Approve git write");
  }

  return allow(risk, reasons);
}

function askOrBlock(
  profileId: AccessProfileId,
  risk: RiskLevel,
  reasons: string[],
  options: { blockInAskMode: boolean; approvalLabel: string },
): PermissionDecision {
  if (options.blockInAskMode && profileId === "ask_for_approval") {
    return {
      decision: "block",
      risk,
      reasons,
    };
  }

  return ask(risk, reasons, options.approvalLabel);
}

function allow(risk: RiskLevel, reasons: string[]): PermissionDecision {
  return {
    decision: "allow",
    risk,
    reasons,
  };
}

function ask(
  risk: RiskLevel,
  reasons: string[],
  requiredApprovalLabel: string,
): PermissionDecision {
  return {
    decision: "ask",
    risk,
    reasons,
    requiredApprovalLabel,
  };
}

function defaultRiskForCapability(capability: ActionCapability): RiskLevel {
  if (
    capability === "safe_ui" ||
    capability === "read_project_file" ||
    capability === "git_read" ||
    capability === "run_validation_command"
  ) {
    return "low";
  }

  if (capability === "write_project_file" || capability === "run_arbitrary_command") {
    return "medium";
  }

  if (
    capability === "delete_project_file" ||
    capability === "use_network" ||
    capability === "git_write" ||
    capability === "package_install" ||
    capability === "database_migration"
  ) {
    return "high";
  }

  return "critical";
}

function reasonForCapability(capability: ActionCapability): string {
  return `Capability ${capability} requires policy evaluation.`;
}

function approvalLabelFor(capability: ActionCapability): string {
  if (capability === "read_project_file") {
    return "Approve project file read";
  }

  if (capability === "write_project_file") {
    return "Approve project file write";
  }

  if (capability === "run_validation_command") {
    return "Approve validation command";
  }

  if (capability === "run_arbitrary_command") {
    return "Approve command";
  }

  if (capability === "use_network") {
    return "Approve network access";
  }

  if (capability === "git_read") {
    return "Approve git read";
  }

  if (capability === "git_write") {
    return "Approve git write";
  }

  if (capability === "package_install") {
    return "Approve package install";
  }

  if (capability === "database_migration") {
    return "Approve database migration";
  }

  if (capability === "deploy") {
    return "Approve deploy";
  }

  return "Approve action";
}
