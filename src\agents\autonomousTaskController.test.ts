import { describe, expect, it } from "vitest";
import type { LocalModelSettings, ProjectBrainState, ProjectRecord } from "../types";
import {
  approveAutonomousRun,
  assertGrantAllowsAction,
  claimNextReadyLeaf,
  completeLeafWithEvidence,
  createApprovalGrant,
  createAutonomousAgentRunRecord,
  createAutonomousRunPayload,
  pauseAutonomousRun,
  recoverAutonomousRunsOnStartup,
  resumeAutonomousRun,
  validateFinalCompletion,
  type AutonomousRunPayload,
} from "./autonomousTaskController";

const now = "2026-07-04T00:00:00.000Z";

const project: ProjectRecord = {
  id: "project_1",
  name: "Cluex",
  description: "",
  rootPath: "C:/work/cluex",
  status: "coding",
  createdAt: now,
  updatedAt: now,
};

const settings: LocalModelSettings = {
  runtime: "ollama",
  endpointUrl: "http://127.0.0.1:11434",
  modelName: "qwen2.5-coder:3b",
  roleModelNames: {
    planner: "qwen2.5:3b",
    coder: "qwen2.5-coder:3b",
    reviewer: "qwen2.5-coder:7b",
    summary: "qwen2.5:1.5b",
  },
  contextSize: 8192,
  temperature: 0.2,
  maxOutputTokens: 2048,
  allowExternalEndpoint: false,
  accessProfileId: "ask_for_approval",
};

function grant(payload: AutonomousRunPayload) {
  return createApprovalGrant({
    id: "grant_1",
    projectRoot: project.rootPath,
    accessProfileId: "ask_for_approval",
    permittedOperations: ["read_file", "write_file", "run_command"],
    allowedPaths: ["src", "tests"],
    deniedPaths: ["src-tauri/target"],
    allowedCommands: ["npm test", "npm run build"],
    maxTaskCount: payload.maxLeafTasks,
    approvedAt: now,
    evidence: "User approved Wave 4A autonomous scope.",
  });
}

describe("autonomous task controller", () => {
  it("creates a durable autonomous run record with requirements, role models, graph, and payload", () => {
    const run = createAutonomousAgentRunRecord({
      runId: "run_1",
      project,
      instruction: "Implement settings persistence, tests, validation, and reviewer evidence",
      settings,
      nowIso: now,
    });

    expect(run.mode).toBe("autonomous");
    expect(run.pipelineMode).toBe("autonomous");
    expect(run.status).toBe("waiting_for_approval");
    expect(run.payload?.kind).toBe("cluex.autonomousRun");
    expect((run.payload as unknown as AutonomousRunPayload).roleProfiles.map((profile) => profile.roleId)).toEqual([
      "chat",
      "planner",
      "coder",
      "reviewer",
    ]);
  });

  it("requires approval before a leaf becomes ready and claims only one model job at a time", () => {
    const payload = createAutonomousRunPayload({
      runId: "run_2",
      project,
      instruction: "Build durable autonomous execution with tests",
      settings,
      nowIso: now,
    });

    expect(payload.readyQueue).toEqual([]);

    const approved = approveAutonomousRun(payload, grant(payload), "2026-07-04T00:01:00.000Z");
    expect(approved.readyQueue).toHaveLength(1);

    const claimed = claimNextReadyLeaf(approved, {
      availableMemoryMb: 12_000,
      nowIso: "2026-07-04T00:02:00.000Z",
    });
    expect(claimed.activeModelJobCount).toBe(1);
    expect(claimed.readyQueue).toEqual([]);
    expect(claimed.taskGraph.filter((task) => task.status === "running")).toHaveLength(1);

    const blockedByActiveJob = claimNextReadyLeaf(claimed, {
      availableMemoryMb: 12_000,
      nowIso: "2026-07-04T00:03:00.000Z",
    });
    expect(blockedByActiveJob.taskGraph.filter((task) => task.status === "running")).toHaveLength(1);
  });

  it("checkpoint-completes leaves only when validation and reviewer evidence both pass", () => {
    const approved = approveAutonomousRun(
      createAutonomousRunPayload({
        runId: "run_3",
        project,
        instruction: "Add tests and documentation",
        settings,
        nowIso: now,
      }),
      grant(
        createAutonomousRunPayload({
          runId: "run_3",
          project,
          instruction: "Add tests and documentation",
          settings,
          nowIso: now,
        }),
      ),
      "2026-07-04T00:01:00.000Z",
    );
    const claimed = claimNextReadyLeaf(approved, {
      availableMemoryMb: 12_000,
      nowIso: "2026-07-04T00:02:00.000Z",
    });
    const runningTask = claimed.taskGraph.find((task) => task.status === "running");
    expect(runningTask).toBeTruthy();

    const failed = completeLeafWithEvidence(claimed, {
      taskId: runningTask?.id ?? "",
      validationPassed: false,
      reviewerPassed: true,
      validationResultId: "validation_failed",
      reviewResultId: "review_passed",
      evidenceSummary: "validation failed",
      changedFileHashes: { "src/a.ts": "abc" },
      nowIso: "2026-07-04T00:03:00.000Z",
    });
    expect(failed.taskGraph.find((task) => task.id === runningTask?.id)?.status).toBe("ready");
    expect(failed.status).toBe("queued");
    expect(failed.activeModelJobCount).toBe(0);
    expect(failed.readyQueue).toEqual([runningTask?.id]);

    const passed = completeLeafWithEvidence(claimed, {
      taskId: runningTask?.id ?? "",
      validationPassed: true,
      reviewerPassed: true,
      validationResultId: "validation_passed",
      reviewResultId: "review_passed",
      operationEvidence: [
        {
          actionId: "action_1",
          actionType: "write_file",
          operationId: "operation_1",
          projectRoot: project.rootPath,
          relativePaths: ["src/a.ts"],
          resultId: "result_1",
          status: "succeeded",
          summary: "write succeeded",
          terminal: true,
        },
      ],
      reviewerDecision: {
        decision: "pass",
        evidenceIds: ["validation_passed", "result_1"],
        id: "review_passed",
        summary: "review passed",
      },
      evidenceSummary: "validation and review passed",
      changedFileHashes: { "src/a.ts": "abc" },
      nowIso: "2026-07-04T00:04:00.000Z",
    });
    expect(passed.taskGraph.find((task) => task.id === runningTask?.id)?.status).toBe("succeeded");
    expect(passed.checkpoints.some((checkpoint) => checkpoint.type === "task_checkpointed")).toBe(true);
  });

  it("recovers running autonomous payloads as interrupted without replaying work", () => {
    const approved = approveAutonomousRun(
      createAutonomousRunPayload({
        runId: "run_4",
        project,
        instruction: "Implement feature and validate",
        settings,
        nowIso: now,
      }),
      grant(
        createAutonomousRunPayload({
          runId: "run_4",
          project,
          instruction: "Implement feature and validate",
          settings,
          nowIso: now,
        }),
      ),
      "2026-07-04T00:01:00.000Z",
    );
    const running = claimNextReadyLeaf(approved, {
      availableMemoryMb: 12_000,
      nowIso: "2026-07-04T00:02:00.000Z",
    });
    const state: ProjectBrainState = {
      projects: [project],
      conversations: [],
      messages: [],
      tasks: [],
      activityEvents: [],
      toolActions: [],
      toolResults: [],
      agentLoopRuns: [],
      agentRuns: [
        {
          id: "run_4",
          projectId: project.id,
          instruction: running.goal,
          intent: "code",
          mode: "autonomous",
          status: "applying_changes",
          summary: "running",
          payload: running as unknown as Record<string, unknown>,
          createdAt: now,
          updatedAt: "2026-07-04T00:02:00.000Z",
        },
      ],
      runAuditEvents: [],
      fileChangeProposals: [],
      validationResults: [],
      modelArtifacts: [],
      automationDefinitions: [],
      agentJobs: [],
      roleEvaluations: [],
    };

    const recovered = recoverAutonomousRunsOnStartup(state, "2026-07-04T00:05:00.000Z");
    const payload = recovered.agentRuns[0]?.payload as unknown as AutonomousRunPayload;
    expect(recovered.agentRuns[0]?.status).toBe("interrupted");
    expect(payload.status).toBe("interrupted");
    expect(payload.activeModelJobCount).toBe(0);
    expect(payload.readyQueue).toEqual([]);
    expect(payload.checkpoints[payload.checkpoints.length - 1]?.summary).toMatch(/no replay/i);
  });

  it("enforces approval grant boundaries for file and command side effects", () => {
    const approval = grant(
      createAutonomousRunPayload({
        runId: "run_5",
        project,
        instruction: "Write source",
        settings,
        nowIso: now,
      }),
    );

    expect(() =>
      assertGrantAllowsAction(approval, { type: "write_file", relativePath: "src/features/a.ts" }),
    ).not.toThrow();
    expect(() =>
      assertGrantAllowsAction(approval, { type: "write_file", relativePath: "src-tauri/target/app.exe" }),
    ).toThrow(/outside|denied/i);
    expect(() =>
      assertGrantAllowsAction(approval, { type: "run_command", command: "npm test -- --run" }),
    ).not.toThrow();
    expect(() =>
      assertGrantAllowsAction(approval, { type: "run_command", command: "cargo publish" }),
    ).toThrow(/outside approved commands/i);
  });

  it("supports pause and resume from checkpointed state", () => {
    const approved = approveAutonomousRun(
      createAutonomousRunPayload({
        runId: "run_6",
        project,
        instruction: "Implement a medium feature",
        settings,
        nowIso: now,
      }),
      grant(
        createAutonomousRunPayload({
          runId: "run_6",
          project,
          instruction: "Implement a medium feature",
          settings,
          nowIso: now,
        }),
      ),
      "2026-07-04T00:01:00.000Z",
    );

    const paused = pauseAutonomousRun(approved, "2026-07-04T00:02:00.000Z");
    expect(paused.status).toBe("paused");
    expect(paused.readyQueue).toEqual([]);

    const resumed = resumeAutonomousRun(paused, {
      availableMemoryMb: 12_000,
      nowIso: "2026-07-04T00:03:00.000Z",
    });
    expect(resumed.status).toBe("queued");
    expect(resumed.readyQueue.length).toBeGreaterThan(0);
    expect(resumed.checkpoints[resumed.checkpoints.length - 1]?.type).toBe("resumed");
  });

  it("resumes an interrupted recovered graph without regenerating it", () => {
    const approved = approveAutonomousRun(
      createAutonomousRunPayload({
        runId: "run_6b",
        project,
        instruction: "Implement a medium feature",
        settings,
        nowIso: now,
      }),
      grant(
        createAutonomousRunPayload({
          runId: "run_6b",
          project,
          instruction: "Implement a medium feature",
          settings,
          nowIso: now,
        }),
      ),
      "2026-07-04T00:01:00.000Z",
    );
    const claimed = claimNextReadyLeaf(approved, {
      availableMemoryMb: 12_000,
      nowIso: "2026-07-04T00:02:00.000Z",
    });
    const interrupted = recoverAutonomousRunsOnStartup(
      {
        projects: [project],
        conversations: [],
        messages: [],
        tasks: [],
        activityEvents: [],
        toolActions: [],
        toolResults: [],
        agentLoopRuns: [],
        agentRuns: [
          {
            id: "run_6b",
            projectId: project.id,
            instruction: claimed.goal,
            intent: "code",
            mode: "autonomous",
            status: "running",
            summary: "running",
            payload: claimed as unknown as Record<string, unknown>,
            createdAt: now,
            updatedAt: "2026-07-04T00:02:00.000Z",
          },
        ],
        runAuditEvents: [],
        fileChangeProposals: [],
        validationResults: [],
        modelArtifacts: [],
        automationDefinitions: [],
        agentJobs: [],
        roleEvaluations: [],
      },
      "2026-07-04T00:03:00.000Z",
    ).agentRuns[0]?.payload as unknown as AutonomousRunPayload;
    const graphVersionBeforeResume = interrupted.graphVersion;

    const resumed = resumeAutonomousRun(interrupted, {
      availableMemoryMb: 12_000,
      nowIso: "2026-07-04T00:04:00.000Z",
    });

    expect(resumed.graphVersion).toBe(graphVersionBeforeResume + 1);
    expect(resumed.status).toBe("queued");
    expect(resumed.activeModelJobCount).toBe(0);
    expect(resumed.taskGraph.filter((task) => task.status === "interrupted")).toHaveLength(0);
    expect(resumed.readyQueue).toHaveLength(1);

    const claimedAgain = claimNextReadyLeaf(resumed, {
      availableMemoryMb: 12_000,
      nowIso: "2026-07-04T00:05:00.000Z",
    });
    expect(claimedAgain.activeModelJobCount).toBe(1);
    expect(claimedAgain.taskGraph.filter((task) => task.status === "running")).toHaveLength(1);
  });

  it("does not mark final completion until every mandatory leaf has validation and review evidence", () => {
    const payload = createAutonomousRunPayload({
      runId: "run_7",
      project,
      instruction: "Implement a tiny feature",
      settings,
      nowIso: now,
    });
    expect(validateFinalCompletion(payload, "2026-07-04T00:01:00.000Z").status).toBe("waiting_approval");
  });
});
