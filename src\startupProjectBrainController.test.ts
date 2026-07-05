import { describe, expect, it, vi } from "vitest";

import { loadProjectBrainForStartup } from "./startupProjectBrainController";
import type { ProjectBrainRepository } from "./storage/projectBrainTypes";
import type { StartupRecoveryCoordinator } from "./storage/startupRecoveryCoordinator";
import type { ProjectBrainState } from "./types";

describe("loadProjectBrainForStartup", () => {
  it("commits the recovered SQLite snapshot without scheduling a stale full-snapshot export", async () => {
    const s1 = brainWithProject("S1");
    const s2 = brainWithProject("S2");
    const exportSnapshot = vi.fn();
    const repository = {
      loadWorkspace: vi.fn(async () => s1),
      saveWorkspace: exportSnapshot,
    } as unknown as ProjectBrainRepository;
    const recovery: StartupRecoveryCoordinator = {
      recover: vi.fn(async () => s1),
      hasRecovered: () => true,
    };

    const result = await loadProjectBrainForStartup({
      createRepository: () => repository,
      isDesktopRuntime: () => true,
      recovery,
      storageMode: { mode: "sqlite", updatedAt: "2026-07-01T00:00:00.000Z" },
    });
    await repository.saveWorkspace(s2);
    await Promise.resolve();
    await Promise.resolve();

    expect(result.brain.projects[0].id).toBe("S1");
    expect(recovery.recover).toHaveBeenCalledTimes(1);
    expect(exportSnapshot).toHaveBeenCalledTimes(1);
    expect(exportSnapshot).toHaveBeenCalledWith(s2);
    expect(exportSnapshot).not.toHaveBeenCalledWith(s1);
  });

  it("does not rerun startup recovery for StrictMode-style duplicate startup invocation", async () => {
    let inFlight: Promise<ProjectBrainState> | undefined;
    let recovered: ProjectBrainState | undefined;
    const recoverWorkspaceOnStartup = vi.fn(async () => brainWithProject("sqlite"));
    const recovery: StartupRecoveryCoordinator = {
      async recover() {
        if (recovered) return recovered;
        inFlight ??= recoverWorkspaceOnStartup().then((state) => {
          recovered = state;
          return state;
        });
        return inFlight;
      },
      hasRecovered: () => Boolean(recovered),
    };
    const repository = {
      loadWorkspace: vi.fn(async () => brainWithProject("sqlite")),
    } as unknown as ProjectBrainRepository;

    const first = loadProjectBrainForStartup({
      createRepository: () => repository,
      isDesktopRuntime: () => true,
      recovery,
      storageMode: { mode: "sqlite", updatedAt: "2026-07-01T00:00:00.000Z" },
    });
    const second = loadProjectBrainForStartup({
      createRepository: () => repository,
      isDesktopRuntime: () => true,
      recovery,
      storageMode: { mode: "sqlite", updatedAt: "2026-07-01T00:00:00.000Z" },
    });

    await Promise.all([first, second]);

    expect(recoverWorkspaceOnStartup).toHaveBeenCalledTimes(1);
  });

  it("sqlite-read mode uses read-only load without startup recovery", async () => {
    const recovery: StartupRecoveryCoordinator = {
      recover: vi.fn(),
      hasRecovered: () => false,
    };
    const repository = {
      loadWorkspace: vi.fn(async () => brainWithProject("read")),
    } as unknown as ProjectBrainRepository;

    const result = await loadProjectBrainForStartup({
      createRepository: () => repository,
      isDesktopRuntime: () => true,
      recovery,
      storageMode: { mode: "sqlite-read", updatedAt: "2026-07-01T00:00:00.000Z" },
    });

    expect(result.brain.projects[0].id).toBe("read");
    expect(recovery.recover).not.toHaveBeenCalled();
  });
});

function brainWithProject(id: string): ProjectBrainState {
  return {
    projects: [
      {
        id,
        name: id,
        description: "",
        rootPath: "C:\\workspace",
        status: "planning",
        createdAt: "2026-07-01T00:00:00.000Z",
        updatedAt: "2026-07-01T00:00:00.000Z",
      },
    ],
    conversations: [],
    messages: [],
    tasks: [],
    activityEvents: [],
    toolActions: [],
    toolResults: [],
    agentLoopRuns: [],
    agentRuns: [],
    runAuditEvents: [],
    fileChangeProposals: [],
    validationResults: [],
    modelArtifacts: [],
    automationDefinitions: [],
    agentJobs: [],
    roleEvaluations: [],
  };
}
