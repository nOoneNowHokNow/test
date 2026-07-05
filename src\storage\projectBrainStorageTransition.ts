import { normalizeProjectBrainState } from "../projectBrain";
import type { ProjectBrainStorageMode, ProjectBrainStorageModeSettings } from "../projectBrainStorageMode";
import type { AgentRunRecord, ProjectBrainState, RuntimeStatus, ToolActionProposal } from "../types";
import { createProjectBrainRepositoryForMode, shouldInterruptRunOnStartup } from "./projectBrainRepository";
import type { ProjectBrainRepository } from "./projectBrainTypes";
import { selectInitialProjectId } from "./initialProjectBrain";

export type ProjectBrainStorageTransitionResult = {
  activeProjectId: string;
  brain: ProjectBrainState;
  status: RuntimeStatus;
  targetMode: ProjectBrainStorageMode;
};

export class ProjectBrainStorageTransitionBlockedError extends Error {
  readonly code = "active_workflow";
  readonly activeWorkflowIds: string[];

  constructor(activeWorkflowIds: string[]) {
    super(
      `Project Brain storage mode cannot change while active workflows are running: ${activeWorkflowIds.join(", ")}`,
    );
    this.name = "ProjectBrainStorageTransitionBlockedError";
    this.activeWorkflowIds = activeWorkflowIds;
  }
}

export async function transitionProjectBrainStorageMode(input: {
  activeProjectId: string;
  currentBrain: ProjectBrainState;
  currentMode: ProjectBrainStorageModeSettings;
  createRepository?: (mode: ProjectBrainStorageMode) => ProjectBrainRepository;
  targetMode: ProjectBrainStorageMode;
}): Promise<ProjectBrainStorageTransitionResult> {
  const normalizedCurrent = normalizeProjectBrainState(input.currentBrain);
  if (input.currentMode.mode === input.targetMode) {
    return {
      activeProjectId: selectExistingProjectId(normalizedCurrent, input.activeProjectId),
      brain: normalizedCurrent,
      status: createStorageModeStatus(input.targetMode),
      targetMode: input.targetMode,
    };
  }

  const activeWorkflowIds = listActiveWorkflowIds(normalizedCurrent);
  if (activeWorkflowIds.length > 0) {
    throw new ProjectBrainStorageTransitionBlockedError(activeWorkflowIds);
  }

  const repository = (input.createRepository ?? createProjectBrainRepositoryForMode)(input.targetMode);
  const loaded = normalizeProjectBrainState(await repository.loadWorkspace());
  const activeTargetWorkflowIds = listActiveWorkflowIds(loaded);
  if (activeTargetWorkflowIds.length > 0) {
    throw new ProjectBrainStorageTransitionBlockedError(activeTargetWorkflowIds);
  }

  return {
    activeProjectId: selectExistingProjectId(loaded, input.activeProjectId),
    brain: loaded,
    status: createStorageModeStatus(input.targetMode),
    targetMode: input.targetMode,
  };
}

export function listActiveWorkflowIds(state: ProjectBrainState): string[] {
  const normalized = normalizeProjectBrainState(state);
  const activeRunIds = normalized.agentRuns
    .filter((run) => shouldBlockStorageTransitionForRun(run))
    .map((run) => run.id);
  const activeActionIds = normalized.toolActions
    .filter(shouldBlockStorageTransitionForAction)
    .map((action) => action.id);
  return [...activeRunIds, ...activeActionIds];
}

function shouldBlockStorageTransitionForRun(run: AgentRunRecord): boolean {
  return shouldInterruptRunOnStartup(run.status);
}

function shouldBlockStorageTransitionForAction(action: ToolActionProposal): boolean {
  if (action.type === "run_command") {
    return action.executionStatus === "executing";
  }

  if (action.type === "template_batch") {
    return action.batchExecutionStatus === "staging" || action.batchExecutionStatus === "ready_to_publish";
  }

  return false;
}

function selectExistingProjectId(state: ProjectBrainState, currentProjectId: string): string {
  if (state.projects.some((project) => project.id === currentProjectId)) {
    return currentProjectId;
  }
  return selectInitialProjectId(state);
}

function createStorageModeStatus(mode: ProjectBrainStorageMode): RuntimeStatus {
  if (mode === "sqlite") {
    return {
      state: "ready",
      message: "Project Brain source: SQLite active",
    };
  }
  if (mode === "sqlite-read") {
    return {
      state: "ready",
      message: "Project Brain source: SQLite read mode",
    };
  }
  return {
    state: "idle",
    message: "Project Brain source: localStorage",
  };
}
