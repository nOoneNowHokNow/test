import type { ProjectBrainState } from "../types";
import type { ProjectBrainStorageModeSettings } from "../projectBrainStorageMode";
import { createEmptyProjectBrainState } from "./projectBrainRepository";

export function selectInitialProjectBrainState(input: {
  isNativeRuntime: boolean;
  localBrain: ProjectBrainState;
  storageMode: ProjectBrainStorageModeSettings;
}): ProjectBrainState {
  if (input.isNativeRuntime && input.storageMode.mode === "sqlite") {
    return createEmptyProjectBrainState();
  }

  return input.localBrain;
}

export function selectInitialProjectId(state: ProjectBrainState): string {
  return state.projects.find((project) => !project.archivedAt)?.id ?? state.projects[0]?.id ?? "";
}
