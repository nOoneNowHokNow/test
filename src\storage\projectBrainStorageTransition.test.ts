import { describe, expect, it, vi } from "vitest";

import type { ProjectBrainState, ProjectRecord } from "../types";
import { assertCanUseNativeCommandAuthority } from "./projectBrainRepository";
import type { ProjectBrainRepository } from "./projectBrainTypes";
import {
  ProjectBrainStorageTransitionBlockedError,
  transitionProjectBrainStorageMode,
} from "./projectBrainStorageTransition";

const now = "2026-06-29T00:00:00.000Z";

function emptyBrain(): ProjectBrainState {
  return {
    projects: [],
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

function project(id: string): ProjectRecord {
  return {
    id,
    name: id,
    description: "",
    rootPath: `C:\\workspace\\${id}`,
    status: "planning",
    createdAt: now,
    updatedAt: now,
  };
}

describe("transitionProjectBrainStorageMode", () => {
  it("loads the newly selected authority with a read-only repository load before commit", async () => {
    const targetBrain = {
      ...emptyBrain(),
      projects: [project("project_sqlite"), project("project_other")],
    };
    const repository = {
      loadWorkspace: vi.fn(async () => targetBrain),
      recoverWorkspaceOnStartup: vi.fn(),
    } as unknown as ProjectBrainRepository;
    const createRepository = vi.fn(() => repository);

    const result = await transitionProjectBrainStorageMode({
      activeProjectId: "project_sqlite",
      currentBrain: { ...emptyBrain(), projects: [project("project_local")] },
      currentMode: { mode: "localStorage", updatedAt: now },
      createRepository,
      targetMode: "sqlite",
    });

    expect(createRepository).toHaveBeenCalledWith("sqlite");
    expect(repository.loadWorkspace).toHaveBeenCalledTimes(1);
    expect(repository.recoverWorkspaceOnStartup).not.toHaveBeenCalled();
    expect(result.brain.projects.map((item) => item.id)).toEqual(["project_sqlite", "project_other"]);
    expect(result.activeProjectId).toBe("project_sqlite");
    expect(result.status.message).toBe("Project Brain source: SQLite active");
  });

  it("SQLite to localStorage commits the localStorage snapshot with the localStorage mode", async () => {
    const session = createSession("sqlite", { ...emptyBrain(), projects: [project("project_sqlite")] });
    const localBrain = { ...emptyBrain(), projects: [project("project_local")] };

    await commitTransition(session, "localStorage", localBrain);

    expect(session.mode.mode).toBe("localStorage");
    expect(session.brain.projects.map((item) => item.id)).toEqual(["project_local"]);
    expect(session.activeProjectId).toBe("project_local");
  });

  it("localStorage to SQLite commits the SQLite snapshot with the SQLite mode", async () => {
    const session = createSession("localStorage", { ...emptyBrain(), projects: [project("project_local")] });
    const sqliteBrain = { ...emptyBrain(), projects: [project("project_sqlite")] };

    await commitTransition(session, "sqlite", sqliteBrain);

    expect(session.mode.mode).toBe("sqlite");
    expect(session.brain.projects.map((item) => item.id)).toEqual(["project_sqlite"]);
    expect(() => assertCanUseNativeCommandAuthority(session.mode.mode)).not.toThrow();
  });

  it("localStorage to sqlite-read displays the SQLite snapshot while remaining read-only", async () => {
    const session = createSession("localStorage", { ...emptyBrain(), projects: [project("project_local")] });
    const sqliteBrain = { ...emptyBrain(), projects: [project("project_sqlite_read")] };

    await commitTransition(session, "sqlite-read", sqliteBrain);

    expect(session.mode.mode).toBe("sqlite-read");
    expect(session.brain.projects.map((item) => item.id)).toEqual(["project_sqlite_read"]);
    expect(() => assertCanUseNativeCommandAuthority(session.mode.mode)).toThrow(/read-only/i);
  });

  it("sqlite-read to SQLite reloads the durable source and enables command authority after success", async () => {
    const session = createSession("sqlite-read", { ...emptyBrain(), projects: [project("project_read")] });
    const sqliteBrain = { ...emptyBrain(), projects: [project("project_active")] };

    await commitTransition(session, "sqlite", sqliteBrain);

    expect(session.mode.mode).toBe("sqlite");
    expect(session.brain.projects.map((item) => item.id)).toEqual(["project_active"]);
    expect(() => assertCanUseNativeCommandAuthority(session.mode.mode)).not.toThrow();
  });

  it("fails closed without recovery or interruption when an active workflow exists", async () => {
    const currentBrain = {
      ...emptyBrain(),
      projects: [project("project_1")],
      agentRuns: [
        {
          id: "run_active",
          projectId: "project_1",
          instruction: "write code",
          intent: "code" as const,
          mode: "default" as const,
          status: "validating" as const,
          summary: "",
          createdAt: now,
          updatedAt: now,
        },
      ],
    };
    const createRepository = vi.fn();

    await expect(
      transitionProjectBrainStorageMode({
        activeProjectId: "project_1",
        currentBrain,
        currentMode: { mode: "localStorage", updatedAt: now },
        createRepository,
        targetMode: "sqlite",
      }),
    ).rejects.toBeInstanceOf(ProjectBrainStorageTransitionBlockedError);

    expect(createRepository).not.toHaveBeenCalled();
    expect(currentBrain.agentRuns[0].status).toBe("validating");
  });

  it("rejects transition when target source contains a validating run", async () => {
    const repository = {
      loadWorkspace: vi.fn(async () => ({
        ...emptyBrain(),
        projects: [project("project_target")],
        agentRuns: [
          {
            id: "run_target_validating",
            projectId: "project_target",
            instruction: "validate",
            intent: "code" as const,
            mode: "default" as const,
            status: "validating" as const,
            summary: "",
            createdAt: now,
            updatedAt: now,
          },
        ],
      })),
      recoverWorkspaceOnStartup: vi.fn(),
    } as unknown as ProjectBrainRepository;

    await expect(
      transitionProjectBrainStorageMode({
        activeProjectId: "project_current",
        currentBrain: { ...emptyBrain(), projects: [project("project_current")] },
        currentMode: { mode: "localStorage", updatedAt: now },
        createRepository: () => repository,
        targetMode: "sqlite",
      }),
    ).rejects.toMatchObject({ activeWorkflowIds: ["run_target_validating"] });

    expect(repository.recoverWorkspaceOnStartup).not.toHaveBeenCalled();
  });

  it("rejects transition when target source contains an executing command", async () => {
    const repository = {
      loadWorkspace: vi.fn(async () => ({
        ...emptyBrain(),
        projects: [project("project_target")],
        toolActions: [
          {
            id: "command_target_executing",
            projectId: "project_target",
            type: "run_command" as const,
            title: "Run tests",
            command: "npm test",
            executable: "npm",
            argv: ["test"],
            cwd: "C:\\workspace",
            reason: "validate",
            status: "approved" as const,
            validationMessage: "ready",
            executionStatus: "executing" as const,
            createdAt: now,
          },
        ],
      })),
      recoverWorkspaceOnStartup: vi.fn(),
    } as unknown as ProjectBrainRepository;

    await expect(
      transitionProjectBrainStorageMode({
        activeProjectId: "project_current",
        currentBrain: { ...emptyBrain(), projects: [project("project_current")] },
        currentMode: { mode: "localStorage", updatedAt: now },
        createRepository: () => repository,
        targetMode: "sqlite",
      }),
    ).rejects.toMatchObject({ activeWorkflowIds: ["command_target_executing"] });
  });

  it("rejects transition when target active state is beyond the first one thousand records", async () => {
    const historicalRuns = Array.from({ length: 1005 }, (_, index) => ({
      id: `run_done_${index}`,
      projectId: "project_target",
      instruction: "historical",
      intent: "code" as const,
      mode: "default" as const,
      status: "done" as const,
      summary: "",
      createdAt: now,
      updatedAt: now,
      completedAt: now,
    }));
    const repository = {
      loadWorkspace: vi.fn(async () => ({
        ...emptyBrain(),
        projects: [project("project_target")],
        agentRuns: [
          ...historicalRuns,
          {
            id: "run_active_after_preview_boundary",
            projectId: "project_target",
            instruction: "validate beyond preview",
            intent: "code" as const,
            mode: "default" as const,
            status: "validating" as const,
            summary: "",
            createdAt: now,
            updatedAt: now,
          },
        ],
      })),
      recoverWorkspaceOnStartup: vi.fn(),
    } as unknown as ProjectBrainRepository;

    await expect(
      transitionProjectBrainStorageMode({
        activeProjectId: "project_current",
        currentBrain: { ...emptyBrain(), projects: [project("project_current")] },
        currentMode: { mode: "localStorage", updatedAt: now },
        createRepository: () => repository,
        targetMode: "sqlite",
      }),
    ).rejects.toMatchObject({ activeWorkflowIds: ["run_active_after_preview_boundary"] });
  });

  it("does not replace the current snapshot when the target authority cannot load", async () => {
    const repository = {
      loadWorkspace: vi.fn(async () => {
        throw new Error("sqlite unavailable");
      }),
      recoverWorkspaceOnStartup: vi.fn(),
    } as unknown as ProjectBrainRepository;

    await expect(
      transitionProjectBrainStorageMode({
        activeProjectId: "project_1",
        currentBrain: { ...emptyBrain(), projects: [project("project_1")] },
        currentMode: { mode: "localStorage", updatedAt: now },
        createRepository: () => repository,
        targetMode: "sqlite",
      }),
    ).rejects.toThrow("sqlite unavailable");

    expect(repository.recoverWorkspaceOnStartup).not.toHaveBeenCalled();
  });

  it("keeps the current session unchanged when a transition load fails", async () => {
    const session = createSession("localStorage", { ...emptyBrain(), projects: [project("project_current")] });
    const repository = {
      loadWorkspace: vi.fn(async () => {
        throw new Error("target load failed");
      }),
      recoverWorkspaceOnStartup: vi.fn(),
    } as unknown as ProjectBrainRepository;

    await expect(
      commitTransition(session, "sqlite", { ...emptyBrain(), projects: [project("project_target")] }, repository),
    ).rejects.toThrow("target load failed");

    expect(session.mode.mode).toBe("localStorage");
    expect(session.brain.projects.map((item) => item.id)).toEqual(["project_current"]);
    expect(session.activeProjectId).toBe("project_current");
  });
});

function createSession(mode: "localStorage" | "sqlite" | "sqlite-read", brain: ProjectBrainState) {
  return {
    activeProjectId: brain.projects[0]?.id ?? "",
    brain,
    mode: { mode, updatedAt: now },
  };
}

async function commitTransition(
  session: ReturnType<typeof createSession>,
  targetMode: "localStorage" | "sqlite" | "sqlite-read",
  targetBrain: ProjectBrainState,
  repositoryOverride?: ProjectBrainRepository,
): Promise<void> {
  const repository =
    repositoryOverride ??
    ({
      loadWorkspace: vi.fn(async () => targetBrain),
      recoverWorkspaceOnStartup: vi.fn(),
    } as unknown as ProjectBrainRepository);
  const result = await transitionProjectBrainStorageMode({
    activeProjectId: session.activeProjectId,
    currentBrain: session.brain,
    currentMode: session.mode,
    createRepository: () => repository,
    targetMode,
  });
  session.brain = result.brain;
  session.activeProjectId = result.activeProjectId;
  session.mode = { mode: targetMode, updatedAt: now };
}
