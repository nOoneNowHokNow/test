import { isTauriRuntime } from "./tauriBackend";
import { normalizeProjectBrainState } from "./projectBrain";
import type { ProjectBrainStorageModeSettings } from "./projectBrainStorageMode";
import { createProjectBrainRepositoryForMode } from "./storage/projectBrainRepository";
import type { ProjectBrainRepository } from "./storage/projectBrainTypes";
import type { StartupRecoveryCoordinator } from "./storage/startupRecoveryCoordinator";
import type { ProjectBrainState } from "./types";

export type StartupProjectBrainResult = {
  brain: ProjectBrainState;
  message: string;
  state: "idle" | "ready" | "warning";
};

export type LoadProjectBrainForStartupInput = {
  createRepository?: (mode: ProjectBrainStorageModeSettings["mode"]) => ProjectBrainRepository;
  isDesktopRuntime?: () => boolean;
  recovery: StartupRecoveryCoordinator;
  storageMode: ProjectBrainStorageModeSettings;
};

export async function loadProjectBrainForStartup(
  input: LoadProjectBrainForStartupInput,
): Promise<StartupProjectBrainResult> {
  if (input.storageMode.mode === "localStorage") {
    const brain = await input.recovery.recover({ storageMode: input.storageMode });
    return {
      brain,
      message: "Project Brain source: localStorage",
      state: "idle",
    };
  }

  const isDesktopRuntime = input.isDesktopRuntime ?? isTauriRuntime;
  if (!isDesktopRuntime()) {
    const brain = await input.recovery.recover({
      storageMode: { ...input.storageMode, mode: "localStorage" },
    });
    return {
      brain,
      message: "SQLite unavailable in browser preview; using localStorage fallback",
      state: "warning",
    };
  }

  const createRepository = input.createRepository ?? createProjectBrainRepositoryForMode;
  const repository = createRepository(input.storageMode.mode);
  const loadedBrain = normalizeProjectBrainState(await repository.loadWorkspace());
  const brain =
    input.storageMode.mode === "sqlite"
      ? await input.recovery.recover({
          storageMode: input.storageMode,
          loadReadOnlyFallback: async () => loadedBrain,
        })
      : loadedBrain;
  return {
    brain,
    message:
      input.storageMode.mode === "sqlite"
        ? "Project Brain source: SQLite active"
        : "Project Brain source: SQLite read mode",
    state: "ready",
  };
}
