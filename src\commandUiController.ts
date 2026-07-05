import { presentDurableCommandResult, type CommandPresentation } from "./commandPresentation";
import { type DurableCommandExecutionResult, executeDurableCommand } from "./commandExecution";
import { runApprovedModelCommandEntry, runManualCommandEntry } from "./commandEntry";
import type { ProjectBrainStorageModeSettings } from "./projectBrainStorageMode";
import { createProjectBrainRepositoryForMode } from "./storage/projectBrainRepository";
import type { ProjectBrainRepository } from "./storage/projectBrainTypes";
import type { ProjectBrainState, ProjectRecord, ToolActionProposal } from "./types";

export type CommandUiEntrySource = "manual" | "model";

export type ExecuteCommandFromUiResult = {
  committedBrain?: ProjectBrainState;
  execution?: DurableCommandExecutionResult;
  message: string;
  presentation?: CommandPresentation;
  source: CommandUiEntrySource;
  status: "completed" | "blocked" | "error";
};

export type ExecuteCommandFromUiInput = {
  action: ToolActionProposal;
  activeCommandRun?: unknown;
  brain: ProjectBrainState;
  createRepository?: (mode: ProjectBrainStorageModeSettings["mode"]) => ProjectBrainRepository;
  executeCommand?: typeof executeDurableCommand;
  onAuthoritativeStateLoaded?: (state: ProjectBrainState) => void;
  storageMode: ProjectBrainStorageModeSettings;
  timeoutMs: number;
};

export async function executeCommandFromUi(input: ExecuteCommandFromUiInput): Promise<ExecuteCommandFromUiResult> {
  const actionProject = input.brain.projects.find((project) => project.id === input.action.projectId);
  const projectRoot = input.action.projectRoot ?? actionProject?.rootPath;
  const source = getUiCommandEntrySource(input.action);
  if (!actionProject || !projectRoot || !input.action.cwd || !input.action.command) {
    return {
      message: "Select a project and an approved command action first.",
      source,
      status: "blocked",
    };
  }

  if (input.activeCommandRun) {
    return {
      message: "Another command is already running for this project.",
      source,
      status: "blocked",
    };
  }

  const executable = input.action.executable ?? "";
  if (!executable) {
    return {
      message: "Command proposal is missing structured executable metadata.",
      source,
      status: "blocked",
    };
  }

  const structuredAction: ToolActionProposal = {
    ...input.action,
    actionId: input.action.actionId ?? input.action.id,
    runId: input.action.runId ?? `manual_run_${input.action.id}`,
    executable,
    argv: input.action.argv ?? [],
    environmentPolicyId: input.action.environmentPolicyId ?? "safe-default",
    timeoutMs: input.timeoutMs,
    maxOutputBytes: input.action.maxOutputBytes ?? 64_000,
    executionStatus: input.action.executionStatus ?? "approved",
  };
  const createRepository = input.createRepository ?? createProjectBrainRepositoryForMode;
  const runCommandEntry = source === "model" ? runApprovedModelCommandEntry : runManualCommandEntry;
  const execution = await runCommandEntry({
    action: structuredAction,
    createRepository,
    executeCommand: input.executeCommand,
    projectRoot,
    storageMode: input.storageMode,
  });
  const loadedBrain = execution.loadedState ?? (await createRepository(input.storageMode.mode).loadWorkspace());
  input.onAuthoritativeStateLoaded?.(loadedBrain);
  const presentation = presentDurableCommandResult(execution);
  return {
    committedBrain: loadedBrain,
    execution,
    message: presentation.message,
    presentation,
    source,
    status: "completed",
  };
}

export function getUiCommandEntrySource(action: ToolActionProposal): CommandUiEntrySource {
  return action.runId ? "model" : "manual";
}

export function getProjectForCommandAction(
  brain: ProjectBrainState,
  action: ToolActionProposal,
): ProjectRecord | undefined {
  return brain.projects.find((project) => project.id === action.projectId);
}
