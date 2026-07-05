import { classifyCommand } from "../tools/commandPolicy";
import type { AgentActionEnvelope, AgentMode, AgentRisk } from "./agentRunTypes";

const modes = new Set<AgentMode>(["fast", "default", "quality", "autonomous"]);
const risks = new Set<AgentRisk>(["low", "medium", "high", "critical"]);
const planStatuses = new Set(["pending", "in_progress", "done", "blocked"]);
const rollbackStrategies = new Set(["git_diff", "file_backup", "manual"]);

export function validateAgentActionEnvelope(value: unknown):
  | {
      ok: true;
      value: AgentActionEnvelope;
    }
  | {
      ok: false;
      errors: string[];
    } {
  const errors: string[] = [];
  const record = asRecord(value);

  if (!record) {
    return { ok: false, errors: ["Envelope must be an object."] };
  }

  if (record.schemaVersion !== 1) errors.push("schemaVersion must be 1.");
  if (!modes.has(record.mode as AgentMode)) errors.push("mode is unsupported.");
  if (!risks.has(record.risk as AgentRisk)) errors.push("risk is unsupported.");
  if (typeof record.confidence !== "number" || record.confidence < 0 || record.confidence > 1) {
    errors.push("confidence must be between 0 and 1.");
  }
  if (typeof record.summary !== "string") errors.push("summary must be a string.");
  if (!isStringArray(record.assumptions)) errors.push("assumptions must be strings.");
  if (!isStringArray(record.questions)) errors.push("questions must be strings.");
  if (typeof record.requiresApproval !== "boolean") errors.push("requiresApproval must be boolean.");
  validatePlan(record.plan, errors);
  validateActions(record.actions, errors);
  validateValidation(record.validation, errors);
  validateRollback(record.rollback, errors);

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: record as AgentActionEnvelope };
}

function validatePlan(value: unknown, errors: string[]) {
  if (!Array.isArray(value)) {
    errors.push("plan must be an array.");
    return;
  }

  value.forEach((item, index) => {
    const record = asRecord(item);
    if (!record) {
      errors.push(`plan[${index}] must be an object.`);
      return;
    }
    if (typeof record.id !== "string") errors.push(`plan[${index}].id must be a string.`);
    if (typeof record.title !== "string") errors.push(`plan[${index}].title must be a string.`);
    if (!planStatuses.has(String(record.status))) errors.push(`plan[${index}].status is unsupported.`);
    if (record.filesLikelyTouched !== undefined && !isStringArray(record.filesLikelyTouched)) {
      errors.push(`plan[${index}].filesLikelyTouched must be strings.`);
    }
  });
}

function validateActions(value: unknown, errors: string[]) {
  if (!Array.isArray(value)) {
    errors.push("actions must be an array.");
    return;
  }

  value.forEach((item, index) => {
    const record = asRecord(item);
    if (!record) {
      errors.push(`actions[${index}] must be an object.`);
      return;
    }
    if (typeof record.id !== "string") errors.push(`actions[${index}].id must be a string.`);
    if (typeof record.reason !== "string") errors.push(`actions[${index}].reason must be a string.`);

    if (record.type === "read_file") {
      if (typeof record.path !== "string") errors.push(`actions[${index}].path must be a string.`);
      return;
    }

    if (record.type === "write_file") {
      if (typeof record.path !== "string") errors.push(`actions[${index}].path must be a string.`);
      if (typeof record.contentPreview !== "string") {
        errors.push(`actions[${index}].contentPreview must be a string.`);
      }
      if (!Array.isArray(record.readDependencyActionIds)) {
        errors.push(`actions[${index}].readDependencyActionIds is required.`);
      }
      return;
    }

    if (record.type === "run_command") {
      if (typeof record.command !== "string") {
        errors.push(`actions[${index}].command must be a string.`);
      } else {
        const policy = classifyCommand(record.command);
        if (policy.blockedByDefault || policy.risk === "high" || policy.risk === "critical") {
          errors.push(`actions[${index}].command is ${policy.risk} risk: ${policy.reasons.join(" ")}`);
        }
      }
      return;
    }

    errors.push(`actions[${index}].type is unsupported.`);
  });
}

function validateValidation(value: unknown, errors: string[]) {
  const record = asRecord(value);
  if (!record) {
    errors.push("validation must be an object.");
    return;
  }
  if (typeof record.required !== "boolean") errors.push("validation.required must be boolean.");
  if (!isStringArray(record.commands)) errors.push("validation.commands must be strings.");
}

function validateRollback(value: unknown, errors: string[]) {
  const record = asRecord(value);
  if (!record) {
    errors.push("rollback must be an object.");
    return;
  }
  if (!rollbackStrategies.has(String(record.strategy))) errors.push("rollback.strategy is unsupported.");
  if (!isStringArray(record.files)) errors.push("rollback.files must be strings.");
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}
