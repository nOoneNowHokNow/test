import { executeDurableCommand, type DurableCommandExecutionResult } from "./commandExecution";
import type { ProjectBrainStorageModeSettings } from "./projectBrainStorageMode";
import {
  assertCanUseNativeCommandAuthority,
  createProjectBrainRepositoryForMode,
} from "./storage/projectBrainRepository";
import type { ProjectBrainRepository } from "./storage/projectBrainTypes";
import type { ToolActionProposal } from "./types";

export type CommandEntrySource = "manual" | "model" | "validation";

export type CommandEntryInput = {
  action: ToolActionProposal;
  createRepository?: (mode: ProjectBrainStorageModeSettings["mode"]) => ProjectBrainRepository;
  executeCommand?: typeof executeDurableCommand;
  projectRoot: string;
  source: CommandEntrySource;
  storageMode: ProjectBrainStorageModeSettings;
};

export async function runApprovedCommandEntry(input: CommandEntryInput): Promise<DurableCommandExecutionResult> {
  assertCanUseNativeCommandAuthority(input.storageMode.mode);
  const repository = (input.createRepository ?? createProjectBrainRepositoryForMode)(input.storageMode.mode);
  const executeCommand = input.executeCommand ?? executeDurableCommand;
  return executeCommand({
    action: input.action,
    projectRoot: input.projectRoot,
    repository,
  });
}

export function runManualCommandEntry(input: Omit<CommandEntryInput, "source">): Promise<DurableCommandExecutionResult> {
  return runApprovedCommandEntry({
    ...input,
    source: "manual",
  });
}

export function runApprovedModelCommandEntry(
  input: Omit<CommandEntryInput, "source">,
): Promise<DurableCommandExecutionResult> {
  return runApprovedCommandEntry({
    ...input,
    source: "model",
  });
}
