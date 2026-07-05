import { describe, expect, it, vi } from "vitest";
import {
  assertCanUseNativeCommandAuthority,
  createProjectBrainRepository,
  createProjectBrainRepositoryForMode,
  finalizeRunRecords,
  markInterruptedRuns,
} from "./projectBrainRepository";
import { createLocalStorageFallbackResult, createProjectBrainMetadataBackup } from "./localStorageMigration";
import {
  approveAutonomousRun,
  claimNextReadyLeaf,
  createAutonomousRunPayload,
  isAutonomousRunPayload,
} from "../agents/autonomousTaskController";
import type {
  AgentRunRecord,
  FileChangeProposal,
  ModelArtifactRecord,
  ProjectBrainState,
  RunAuditEvent,
  ToolActionProposal,
  ToolExecutionResult,
  ValidationResultRecord,
} from "../types";

const now = "2026-06-14T00:00:00.000Z";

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

function run(status: AgentRunRecord["status"]): AgentRunRecord {
  return {
    id: `run_${status}`,
    projectId: "project_1",
    instruction: "fix bug",
    intent: "code",
    mode: "default",
    status,
    summary: "",
    createdAt: now,
    updatedAt: now,
  };
}

describe("Project Brain repository helpers", () => {
  it("blocks native command authority unless SQLite is active", () => {
    expect(() => assertCanUseNativeCommandAuthority("sqlite")).not.toThrow();
    expect(() => assertCanUseNativeCommandAuthority("localStorage")).toThrow(
      /requires SQLite Project Brain authority/i,
    );
    expect(() => assertCanUseNativeCommandAuthority("sqlite-read")).toThrow(/read-only/i);
  });

  it("explicit localStorage repository remains localStorage even in a desktop-like runtime", async () => {
    const storage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage: storage, __TAURI_INTERNALS__: {} });
    const repo = createProjectBrainRepositoryForMode("localStorage");
    await repo.saveWorkspace({
      ...emptyBrain(),
      agentRuns: [run("validating")],
    });

    const loaded = await repo.loadWorkspace();

    expect(loaded.agentRuns[0].status).toBe("validating");
    expect(storage.getItem("cluex.projectBrain.v1")).toContain("validating");
    vi.unstubAllGlobals();
  });

  it("explicit sqlite-read repository blocks workflow mutation", async () => {
    const storage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage: storage });
    storage.setItem(
      "cluex.projectBrain.v1",
      JSON.stringify({
        ...emptyBrain(),
        agentRuns: [run("validating")],
      }),
    );
    const repo = createProjectBrainRepositoryForMode("sqlite-read");

    const loaded = await repo.loadWorkspace();

    expect(loaded.agentRuns[0].status).toBe("validating");
    await expect(repo.saveWorkspace(emptyBrain())).rejects.toThrow(/read-only/i);
    vi.unstubAllGlobals();
  });

  it("marks unfinished runs as interrupted without resuming them", () => {
    const state = {
      ...emptyBrain(),
      agentRuns: [
        run("planning"),
        run("running"),
        run("waiting_for_approval"),
        run("done"),
        run("failed"),
        run("interrupted"),
      ],
    };

    const next = markInterruptedRuns(state);

    expect(next.agentRuns[0]).toMatchObject({ status: "interrupted" });
    expect(next.agentRuns[0].summary).toBe(
      "This run was interrupted before completion. Review it and start a new run if needed.",
    );
    expect(next.agentRuns[1]).toMatchObject({ status: "interrupted" });
    expect(next.agentRuns[2]).toMatchObject({ status: "waiting_for_approval" });
    expect(next.agentRuns[3]).toMatchObject({ status: "done" });
    expect(next.agentRuns[4]).toMatchObject({ status: "failed" });
    expect(next.agentRuns[5]).toMatchObject({ status: "interrupted" });
    expect(next.runAuditEvents).toContainEqual(
      expect.objectContaining({
        id: "audit_run_planning_interrupted",
        runId: "run_planning",
        type: "run_interrupted",
        metadata: expect.objectContaining({
          autoResumeForbidden: true,
          previousStatus: "planning",
        }),
      }),
    );
    expect(next.runAuditEvents.some((event) => event.runId === "run_waiting_for_approval")).toBe(false);
    expect(next.runAuditEvents).toContainEqual(
      expect.objectContaining({
        id: "audit_run_running_interrupted",
        runId: "run_running",
        type: "run_interrupted",
        metadata: expect.objectContaining({
          autoResumeForbidden: true,
          previousStatus: "running",
        }),
      }),
    );
  });

  it("reconciles stale running autonomous payloads during startup recovery", () => {
    const created = createAutonomousRunPayload({
      nowIso: now,
      project: {
        description: "",
        id: "project_1",
        name: "Project",
        rootPath: "C:\\workspace",
        status: "coding",
        createdAt: now,
        updatedAt: now,
      },
      runId: "run_auto",
      settings: {
        accessProfileId: "approve_for_me",
        allowExternalEndpoint: false,
        contextSize: 4096,
        endpointUrl: "http://127.0.0.1:11434",
        maxOutputTokens: 1024,
        modelName: "qwen2.5:1.5b",
        runtime: "ollama",
        temperature: 0.1,
      },
      instruction: "Create a small demo.",
    });
    const approved = approveAutonomousRun(
      created,
      {
        accessProfileId: "approve_for_me",
        allowedCommands: ["npm test"],
        allowedPaths: ["."],
        approvedAt: now,
        approvedBy: "user",
        deniedPaths: [],
        evidence: "test",
        id: "grant_1",
        maxFilesChanged: 3,
        maxTaskCount: 20,
        maxAttemptsPerLeaf: 2,
        permittedOperations: ["write_file", "run_command", "read_file"],
        projectRoot: "C:\\workspace",
      },
      now,
    );
    const runningPayload = claimNextReadyLeaf(approved, {
      availableMemoryMb: 8192,
      nowIso: now,
    });

    const next = markInterruptedRuns({
      ...emptyBrain(),
      agentRuns: [
        {
          ...run("running"),
          id: "run_auto",
          payload: runningPayload as unknown as Record<string, unknown>,
        },
      ],
    });
    const recovered = next.agentRuns[0];

    expect(recovered.status).toBe("interrupted");
    expect(isAutonomousRunPayload(recovered.payload)).toBe(true);
    if (isAutonomousRunPayload(recovered.payload)) {
      expect(recovered.payload.status).toBe("interrupted");
      expect(recovered.payload.activeModelJobCount).toBe(0);
      expect(recovered.payload.readyQueue).toEqual([]);
      expect(recovered.payload.taskGraph.some((task) => task.status === "running")).toBe(false);
      expect(recovered.payload.taskGraph.some((task) => task.status === "interrupted")).toBe(true);
      expect(recovered.payload.modelCallLedger.every((entry) => entry.status !== "scheduled")).toBe(true);
    }
  });

  it("does not duplicate startup interruption audit events", () => {
    const next = markInterruptedRuns(markInterruptedRuns({ ...emptyBrain(), agentRuns: [run("planning")] }));

    expect(next.runAuditEvents.filter((event) => event.id === "audit_run_planning_interrupted")).toHaveLength(1);
  });

  it("marks unfinished command executions interrupted without replay", () => {
    const next = markInterruptedRuns({
      ...emptyBrain(),
      toolActions: [
        {
          id: "tool_command_1",
          projectId: "project_1",
          runId: "run_command_1",
          type: "run_command",
          title: "Run tests",
          command: "npm test",
          executable: "npm",
          argv: ["test"],
          cwd: "C:\\workspace",
          reason: "validate",
          status: "approved",
          validationMessage: "Ready",
          executionStatus: "executing",
          createdAt: now,
        },
      ],
    });

    expect(next.toolActions[0]).toMatchObject({ executionStatus: "interrupted" });
    expect(next.runAuditEvents).toContainEqual(
      expect.objectContaining({
        id: "audit_tool_command_1_command_interrupted",
        runId: "run_command_1",
        type: "run_interrupted",
      }),
    );
  });

  it("reconciles executing command proposals from durable terminal results", () => {
    const next = markInterruptedRuns({
      ...emptyBrain(),
      toolActions: [
        {
          id: "tool_command_2",
          projectId: "project_1",
          runId: "run_command_2",
          type: "run_command",
          title: "Run tests",
          command: "npm test",
          executable: "npm",
          argv: ["test"],
          cwd: "C:\\workspace",
          reason: "validate",
          status: "approved",
          validationMessage: "Ready",
          executionStatus: "executing",
          lastExecutionResultId: "result_2",
          createdAt: now,
        },
      ],
      toolResults: [
        {
          id: "result_2",
          projectId: "project_1",
          actionId: "tool_command_2",
          actionType: "run_command",
          status: "success",
          summary: "Command succeeded: npm test",
          createdAt: now,
        },
      ],
    });

    expect(next.toolActions[0]).toMatchObject({
      executionStatus: "succeeded",
      lastExecutionResultId: "result_2",
    });
    expect(next.runAuditEvents.some((event) => event.id === "audit_tool_command_2_command_interrupted")).toBe(false);
  });

  it("fails closed when terminal command proposal contradicts durable terminal result", () => {
    const next = markInterruptedRuns({
      ...emptyBrain(),
      toolActions: [
        {
          id: "tool_command_conflict",
          projectId: "project_1",
          runId: "run_command_conflict",
          type: "run_command",
          title: "Run tests",
          command: "npm test",
          executable: "npm",
          argv: ["test"],
          cwd: "C:\\workspace",
          reason: "validate",
          status: "approved",
          validationMessage: "Ready",
          executionStatus: "succeeded",
          lastExecutionResultId: "result_conflict",
          createdAt: now,
        },
      ],
      toolResults: [
        {
          id: "result_conflict",
          projectId: "project_1",
          actionId: "tool_command_conflict",
          actionType: "run_command",
          status: "error",
          summary: "Command failed: npm test",
          terminationReason: "process_exit",
          createdAt: now,
        },
      ],
    });

    expect(next.toolActions[0]).toMatchObject({
      executionStatus: "succeeded",
      lastExecutionResultId: "result_conflict",
    });
    expect(next.runAuditEvents).toContainEqual(
      expect.objectContaining({
        id: "audit_tool_command_conflict_command_state_conflict",
        type: "validation_failed",
        metadata: expect.objectContaining({
          proposalExecutionStatus: "succeeded",
          resultStatus: "failed",
          reason: "command_recovery_consistency_failure",
        }),
      }),
    );

    const recoveredAgain = markInterruptedRuns(next);
    expect(
      recoveredAgain.runAuditEvents.filter(
        (event) => event.id === "audit_tool_command_conflict_command_state_conflict",
      ),
    ).toHaveLength(1);
  });

  it("finalizes a durable run by repairing missing final or terminal audit events independently", () => {
    const state = {
      ...emptyBrain(),
      agentRuns: [run("summarizing")],
      runAuditEvents: [
        {
          id: "audit_existing_summary",
          runId: "run_summarizing",
          projectId: "project_1",
          type: "final_summary_created" as const,
          message: "summary exists",
          createdAt: now,
        },
      ],
    };

    const next = finalizeRunRecords(state, {
      runId: "run_summarizing",
      projectId: "project_1",
      status: "done",
      terminalType: "run_completed",
      message: "Done",
      completedAt: "2026-06-14T01:00:00.000Z",
    });

    expect(next.agentRuns[0]).toMatchObject({ status: "done", summary: "Done" });
    expect(next.runAuditEvents.filter((event) => event.type === "final_summary_created")).toHaveLength(1);
    expect(next.runAuditEvents).toContainEqual(
      expect.objectContaining({
        id: "audit_run_summarizing_terminal",
        runId: "run_summarizing",
        type: "run_completed",
      }),
    );
  });

  it("rejects finalization for missing agent runs without creating orphan audit events", () => {
    const state = emptyBrain();

    expect(() =>
      finalizeRunRecords(state, {
        runId: "run_missing",
        projectId: "project_1",
        status: "failed",
        terminalType: "run_failed",
        message: "Action parsing failed",
        completedAt: "2026-06-14T01:00:00.000Z",
      }),
    ).toThrow("Cannot finalize missing AgentRun run_missing.");

    expect(state.agentRuns).toHaveLength(0);
    expect(state.runAuditEvents).toHaveLength(0);
  });

  it("finalizes through the local repository boundary idempotently", async () => {
    const storage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage: storage });
    const repo = createProjectBrainRepository();
    await repo.saveWorkspace({
      ...emptyBrain(),
      agentRuns: [{ ...run("summarizing"), id: "run_final", accessProfileId: "approve_for_me" }],
    });

    const input = {
      runId: "run_final",
      projectId: "project_1",
      status: "done" as const,
      terminalType: "run_completed" as const,
      message: "Final summary",
      completedAt: "2026-06-14T01:00:00.000Z",
      metadata: { validationId: "validation_1" },
    };
    await repo.finalizeRun(input);
    await repo.finalizeRun(input);

    const loaded = await repo.loadWorkspace();
    expect(loaded.agentRuns[0]).toMatchObject({
      id: "run_final",
      status: "done",
      summary: "Final summary",
      accessProfileId: "approve_for_me",
      completedAt: "2026-06-14T01:00:00.000Z",
    });
    expect(loaded.runAuditEvents.filter((event) => event.type === "final_summary_created")).toHaveLength(1);
    expect(loaded.runAuditEvents.filter((event) => event.type === "run_completed")).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it("does not expose terminal state when repository finalization commit fails, then retries safely", async () => {
    const storage = createFailOnceStorage();
    vi.stubGlobal("window", { localStorage: storage });
    const repo = createProjectBrainRepository();
    await repo.saveWorkspace({
      ...emptyBrain(),
      agentRuns: [{ ...run("summarizing"), id: "run_retry" }],
    });

    storage.failNextSet = true;
    await expect(
      repo.finalizeRun({
        runId: "run_retry",
        projectId: "project_1",
        status: "failed",
        terminalType: "run_failed",
        message: "Validation failed",
        completedAt: "2026-06-14T01:00:00.000Z",
      }),
    ).rejects.toThrow("forced localStorage write failure");

    expect((await repo.getAgentRun("run_retry"))?.status).toBe("summarizing");

    await repo.finalizeRun({
      runId: "run_retry",
      projectId: "project_1",
      status: "failed",
      terminalType: "run_failed",
      message: "Validation failed",
      completedAt: "2026-06-14T01:00:00.000Z",
    });

    const loaded = await repo.loadWorkspace();
    expect(loaded.agentRuns[0]).toMatchObject({ id: "run_retry", status: "failed" });
    expect(loaded.runAuditEvents.filter((event) => event.type === "final_summary_created")).toHaveLength(1);
    expect(loaded.runAuditEvents.filter((event) => event.type === "run_failed")).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it("ordinary repository reload is read-only and preserves active phases", async () => {
    const storage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage: storage });
    const repo = createProjectBrainRepository();
    await repo.saveWorkspace({
      ...emptyBrain(),
      agentRuns: [
        { ...run("waiting_for_approval"), id: "run_wait", accessProfileId: "full_access" },
        { ...run("applying_changes"), id: "run_apply", accessProfileId: "approve_for_me" },
        { ...run("validating"), id: "run_validate", accessProfileId: "full_access" },
      ],
    });

    const loaded = await repo.loadWorkspace();

    expect(loaded.agentRuns.find((item) => item.id === "run_wait")).toMatchObject({
      status: "waiting_for_approval",
      accessProfileId: "full_access",
    });
    expect(loaded.agentRuns.find((item) => item.id === "run_apply")).toMatchObject({
      status: "applying_changes",
      accessProfileId: "approve_for_me",
    });
    expect(loaded.agentRuns.find((item) => item.id === "run_validate")).toMatchObject({
      status: "validating",
      accessProfileId: "full_access",
    });
    expect(loaded.runAuditEvents.filter((event) => event.id === "audit_run_apply_interrupted")).toHaveLength(0);
    expect(loaded.runAuditEvents.filter((event) => event.id === "audit_run_validate_interrupted")).toHaveLength(0);
    expect(loaded.runAuditEvents.some((event) => event.runId === "run_wait")).toBe(false);
    vi.unstubAllGlobals();
  });

  it("startup recovery interrupts active phases exactly once", async () => {
    const storage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage: storage });
    const repo = createProjectBrainRepository();
    await repo.saveWorkspace({
      ...emptyBrain(),
      agentRuns: [
        { ...run("waiting_for_approval"), id: "run_wait", accessProfileId: "full_access" },
        { ...run("applying_changes"), id: "run_apply", accessProfileId: "approve_for_me" },
        { ...run("validating"), id: "run_validate", accessProfileId: "full_access" },
      ],
    });

    await repo.recoverWorkspaceOnStartup();
    const recoveredAgain = await repo.recoverWorkspaceOnStartup();

    expect(recoveredAgain.agentRuns.find((item) => item.id === "run_wait")).toMatchObject({
      status: "waiting_for_approval",
      accessProfileId: "full_access",
    });
    expect(recoveredAgain.agentRuns.find((item) => item.id === "run_apply")).toMatchObject({
      status: "interrupted",
      accessProfileId: "approve_for_me",
    });
    expect(recoveredAgain.agentRuns.find((item) => item.id === "run_validate")).toMatchObject({
      status: "interrupted",
      accessProfileId: "full_access",
    });
    expect(recoveredAgain.runAuditEvents.filter((event) => event.id === "audit_run_apply_interrupted")).toHaveLength(1);
    expect(recoveredAgain.runAuditEvents.filter((event) => event.id === "audit_run_validate_interrupted")).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it("exports metadata backup with secret-like values redacted", () => {
    const backup = createProjectBrainMetadataBackup(
      {
        ...emptyBrain(),
        messages: [
          {
            id: "message_1",
            conversationId: "conversation_1",
            role: "user",
            content: "API_KEY=secret-value",
            createdAt: now,
          },
        ],
      },
      "localStorage",
    );

    expect(JSON.stringify(backup)).toContain("[redacted]");
    expect(JSON.stringify(backup)).not.toContain("secret-value");
    expect(backup.note).toContain("Metadata/history backup only");
    expect(backup.metadata.includes).toContain("validation summaries");
  });

  it("creates localStorage fallback warning result", () => {
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem: () => undefined } });
    const result = createLocalStorageFallbackResult("SQLite unavailable");
    expect(result).toMatchObject({ mode: "localStorage", migrated: false, warning: "SQLite unavailable" });
    vi.unstubAllGlobals();
  });

  it("models durable run, audit, file change, and validation records", () => {
    const audit: RunAuditEvent = {
      id: "audit_1",
      runId: "run_1",
      projectId: "project_1",
      type: "validation_requested",
      message: "Validation requested",
      createdAt: now,
    };
    const change: FileChangeProposal = {
      id: "change_1",
      runId: "run_1",
      projectId: "project_1",
      kind: "modify",
      relativePath: "src/App.tsx",
      absolutePath: "C:/repo/src/App.tsx",
      reason: "Fix bug",
      risk: "medium",
      status: "proposed",
      createdAt: now,
    };
    const validation: ValidationResultRecord = {
      id: "validation_1",
      runId: "run_1",
      projectId: "project_1",
      command: "npm test",
      status: "passed",
      summary: "Passed",
      importantLines: [],
      createdAt: now,
    };

    expect(audit.runId).toBe("run_1");
    expect(change.relativePath).toBe("src/App.tsx");
    expect(validation.command).toBe("npm test");
  });

  it("persists local repository records through the mutation boundary", async () => {
    const storage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage: storage });
    const repo = createProjectBrainRepository();
    const project = {
      id: "project_1",
      name: "Cluex",
      description: "Local",
      rootPath: "C:/repo",
      status: "planning" as const,
      createdAt: now,
      updatedAt: now,
    };
    const agentRun = run("created");
    const audit: RunAuditEvent = {
      id: "audit_1",
      runId: agentRun.id,
      projectId: project.id,
      type: "run_created",
      message: "created",
      createdAt: now,
    };
    const validation: ValidationResultRecord = {
      id: "validation_1",
      runId: agentRun.id,
      projectId: project.id,
      command: "npm test",
      cwd: "C:/repo",
      projectRoot: "C:/repo",
      status: "failed",
      exitCode: 1,
      summary: "Failed",
      importantLines: ["src/App.tsx"],
      outputPreview: "stderr preview",
      outputTruncated: false,
      createdAt: now,
    };
    const artifact: ModelArtifactRecord = {
      id: "artifact_1",
      projectId: project.id,
      runId: agentRun.id,
      role: "planner",
      artifactType: "plannerOutput",
      summary: "Plan",
      payloadPreview: "{}",
      createdAt: now,
    };

    await repo.saveWorkspace(emptyBrain());
    await repo.saveProject(project);
    await repo.saveAgentRun(agentRun);
    await repo.updateAgentRunStatus(agentRun.id, { status: "planning", summary: "Planning" });
    await repo.saveRunAuditEvent(audit);
    await repo.saveValidationResult(validation);
    await repo.saveModelArtifact(artifact);
    await repo.saveConversationEntry({
      conversation: {
        id: "conversation_1",
        projectId: project.id,
        title: "hello",
        mode: "default",
        createdAt: now,
        updatedAt: now,
      },
      messages: [
        {
          id: "message_1",
          conversationId: "conversation_1",
          role: "user",
          content: "hello",
          createdAt: now,
        },
      ],
    });

    const loaded = await repo.loadWorkspace();
    expect(loaded.projects).toHaveLength(1);
    expect(await repo.getAgentRun(agentRun.id)).toMatchObject({ status: "planning" });
    expect(await repo.listProjectRuns(project.id)).toHaveLength(1);
    expect(loaded.runAuditEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "audit_1", type: "run_created" }),
      ]),
    );
    expect(loaded.validationResults[0]).toMatchObject({ cwd: "C:/repo", outputPreview: "stderr preview" });
    expect(loaded.modelArtifacts).toHaveLength(1);
    expect(loaded.conversations).toHaveLength(1);

    const backup = await repo.exportProjectBrainBackup();
    expect(backup.projectBrain.validationResults).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it("keeps proposal, execution, and validation mutations behind successful repository commits", async () => {
    const storage = createFailOnceStorage();
    vi.stubGlobal("window", { localStorage: storage });
    const repo = createProjectBrainRepository();
    await repo.saveWorkspace(emptyBrain());

    const action: ToolActionProposal = {
      id: "action_1",
      projectId: "project_1",
      type: "write_file",
      title: "Write file",
      path: "src/App.tsx",
      contentPreview: "export {};",
      reason: "test",
      status: "pending",
      validationMessage: "approval required",
      createdAt: now,
    };
    const result: ToolExecutionResult = {
      id: "tool_result_1",
      projectId: "project_1",
      actionId: action.id,
      actionType: "write_file",
      status: "success",
      summary: "Wrote file",
      path: "src/App.tsx",
      createdAt: now,
    };
    const validation: ValidationResultRecord = {
      id: "validation_commit_1",
      runId: "run_1",
      projectId: "project_1",
      command: "npm test",
      status: "passed",
      summary: "Passed",
      importantLines: [],
      createdAt: now,
    };

    storage.failNextSet = true;
    await expect(repo.saveToolActionProposal(action)).rejects.toThrow("forced localStorage write failure");
    expect((await repo.loadWorkspace()).toolActions).toHaveLength(0);
    await repo.saveToolActionProposal(action);

    storage.failNextSet = true;
    await expect(repo.saveToolExecutionResult(result)).rejects.toThrow("forced localStorage write failure");
    let loaded = await repo.loadWorkspace();
    expect(loaded.toolResults).toHaveLength(0);
    expect(loaded.toolActions[0]).toMatchObject({ id: action.id, status: "pending" });
    await repo.saveToolExecutionResult(result);

    storage.failNextSet = true;
    await expect(repo.saveValidationResult(validation)).rejects.toThrow("forced localStorage write failure");
    loaded = await repo.loadWorkspace();
    expect(loaded.validationResults).toHaveLength(0);
    await repo.saveValidationResult(validation);

    loaded = await repo.loadWorkspace();
    expect(loaded.toolActions[0]).toMatchObject({ id: action.id, status: "executed" });
    expect(loaded.toolResults).toContainEqual(expect.objectContaining({ id: result.id }));
    expect(loaded.validationResults).toContainEqual(expect.objectContaining({ id: validation.id }));
    vi.unstubAllGlobals();
  });

  it("reloads successful repository mutations and ignores a different localStorage instance", async () => {
    const authoritativeStorage = createMemoryStorage();
    vi.stubGlobal("window", { localStorage: authoritativeStorage });
    const repo = createProjectBrainRepository();
    const action: ToolActionProposal = {
      id: "action_authoritative",
      projectId: "project_1",
      type: "run_command",
      title: "Run tests",
      command: "npm test",
      reason: "test",
      status: "approved",
      validationMessage: "safe validation command",
      createdAt: now,
    };
    await repo.saveWorkspace(emptyBrain());
    await repo.saveToolActionProposal(action);

    const conflictingStorage = createMemoryStorage();
    conflictingStorage.setItem(
      "cluex.projectBrain.v1",
      JSON.stringify({
        ...emptyBrain(),
        toolActions: [{ ...action, id: "action_conflict", title: "Wrong source" }],
      }),
    );
    vi.stubGlobal("window", { localStorage: authoritativeStorage });

    const loaded = await createProjectBrainRepository().loadWorkspace();
    expect(loaded.toolActions).toContainEqual(expect.objectContaining({ id: "action_authoritative" }));
    expect(loaded.toolActions).not.toContainEqual(expect.objectContaining({ id: "action_conflict" }));
    vi.unstubAllGlobals();
  });
});

function createMemoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

function createFailOnceStorage(): Storage & { failNextSet: boolean } {
  const storage = createMemoryStorage() as Storage & { failNextSet: boolean };
  const setItem = storage.setItem.bind(storage);
  storage.failNextSet = false;
  storage.setItem = (key: string, value: string) => {
    if (storage.failNextSet) {
      storage.failNextSet = false;
      throw new Error("forced localStorage write failure");
    }
    setItem(key, value);
  };
  return storage;
}
