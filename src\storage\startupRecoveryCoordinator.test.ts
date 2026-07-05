import { beforeEach, describe, expect, it, vi } from "vitest";

import { createStartupRecoveryCoordinator } from "./startupRecoveryCoordinator";
import { createEmptyProjectBrainState } from "./projectBrainRepository";

vi.mock("./projectBrainRepository", async () => {
  const actual = await vi.importActual<typeof import("./projectBrainRepository")>("./projectBrainRepository");
  return {
    ...actual,
    createProjectBrainRepositoryForMode: vi.fn(() => ({
      recoverWorkspaceOnStartup: vi.fn(async () => createEmptyProjectBrainState()),
    })),
  };
});

describe("startupRecoveryCoordinator", () => {
  beforeEach(async () => {
    const module = await import("./projectBrainRepository");
    vi.mocked(module.createProjectBrainRepositoryForMode).mockClear();
  });

  it("runs recovery exactly once for an application session", async () => {
    const module = await import("./projectBrainRepository");
    const factory = vi.mocked(module.createProjectBrainRepositoryForMode);
    let recoverCalls = 0;
    factory.mockReturnValue({
      recoverWorkspaceOnStartup: async () => {
        recoverCalls += 1;
        return createEmptyProjectBrainState();
      },
    } as ReturnType<typeof module.createProjectBrainRepositoryForMode>);
    const coordinator = createStartupRecoveryCoordinator();

    await coordinator.recover({ storageMode: { mode: "sqlite", updatedAt: "1" } });
    await coordinator.recover({ storageMode: { mode: "sqlite", updatedAt: "1" } });
    await coordinator.recover({ storageMode: { mode: "localStorage", updatedAt: "2" } });

    expect(recoverCalls).toBe(1);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(coordinator.hasRecovered()).toBe(true);
  });

  it("coalesces React StrictMode-style concurrent startup calls", async () => {
    const module = await import("./projectBrainRepository");
    const factory = vi.mocked(module.createProjectBrainRepositoryForMode);
    let recoverCalls = 0;
    factory.mockReturnValue({
      recoverWorkspaceOnStartup: async () => {
        recoverCalls += 1;
        await Promise.resolve();
        return createEmptyProjectBrainState();
      },
    } as ReturnType<typeof module.createProjectBrainRepositoryForMode>);
    const coordinator = createStartupRecoveryCoordinator();

    await Promise.all([
      coordinator.recover({ storageMode: { mode: "sqlite", updatedAt: "1" } }),
      coordinator.recover({ storageMode: { mode: "sqlite", updatedAt: "1" } }),
    ]);

    expect(recoverCalls).toBe(1);
  });

  it("sqlite-read startup uses a read-only loader without recovery mutation", async () => {
    const module = await import("./projectBrainRepository");
    const factory = vi.mocked(module.createProjectBrainRepositoryForMode);
    const coordinator = createStartupRecoveryCoordinator();
    const state = createEmptyProjectBrainState();

    const recovered = await coordinator.recover({
      storageMode: { mode: "sqlite-read", updatedAt: "1" },
      loadReadOnlyFallback: () => state,
    });

    expect(recovered).toBe(state);
    expect(factory).not.toHaveBeenCalled();
  });
});
