import type { ProjectBrainState } from "../types";
import type { ProjectBrainStorageModeSettings } from "../projectBrainStorageMode";
import { createProjectBrainRepositoryForMode } from "./projectBrainRepository";

export type StartupRecoveryCoordinator = {
  recover(input: {
    storageMode: ProjectBrainStorageModeSettings;
    loadReadOnlyFallback?: () => Promise<ProjectBrainState> | ProjectBrainState;
  }): Promise<ProjectBrainState>;
  hasRecovered(): boolean;
};

export function createStartupRecoveryCoordinator(): StartupRecoveryCoordinator {
  let recovered = false;
  let inFlight: Promise<ProjectBrainState> | undefined;
  let recoveredState: ProjectBrainState | undefined;

  return {
    async recover(input) {
      if (recovered && recoveredState) {
        return recoveredState;
      }
      if (inFlight) {
        return inFlight;
      }

      inFlight = (async () => {
        if (input.storageMode.mode === "sqlite-read") {
          if (!input.loadReadOnlyFallback) {
            throw new Error("SQLite read mode startup requires a read-only loader.");
          }
          recoveredState = await input.loadReadOnlyFallback();
        } else {
          recoveredState = await createProjectBrainRepositoryForMode(input.storageMode.mode)
            .recoverWorkspaceOnStartup();
        }
        recovered = true;
        return recoveredState;
      })();

      try {
        return await inFlight;
      } finally {
        inFlight = undefined;
      }
    },
    hasRecovered() {
      return recovered;
    },
  };
}
