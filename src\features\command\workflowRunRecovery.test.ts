import { describe, expect, it } from "vitest";
import type { ProjectBrainState } from "../../types";
import {
  findUnresolvedWorkflowReferences,
  hasFinalSummaryAuditEvent,
  hasProjectSelectionDrift,
  hasTerminalAuditEvent,
  isRunActivelyExecuting,
  reconstructCurrentTaskRunFromBrain,
} from "./workflowRunRecovery";

function createBrain(): ProjectBrainState {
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

describe("workflowRunRecovery", () => {
  it("reconstructs the latest durable run with action and result ids", () => {
    const brain = createBrain();
    brain.agentRuns.push({
      id: "run_1",
      projectId: "project_1",
      instruction: "edit src/App.tsx",
      intent: "code",
      mode: "default",
      status: "waiting_for_approval",
      summary: "Waiting for approval.",
      accessProfileId: "full_access",
      createdAt: "2026-06-25T10:00:00.000Z",
      updatedAt: "2026-06-25T10:05:00.000Z",
    });
    brain.runAuditEvents.push({
      id: "audit_1",
      runId: "run_1",
      projectId: "project_1",
      type: "file_change_proposed",
      message: "change proposed",
      createdAt: "2026-06-25T10:01:00.000Z",
      metadata: { actionId: "action_1" },
    });
    brain.fileChangeProposals.push({
      id: "file_change_action_1",
      actionId: "action_1",
      runId: "run_1",
      projectId: "project_1",
      kind: "modify",
      relativePath: "src/App.tsx",
      absolutePath: "C:/repo/src/App.tsx",
      reason: "edit",
      risk: "medium",
      status: "proposed",
      createdAt: "2026-06-25T10:01:00.000Z",
    });
    brain.toolResults.push({
      id: "result_1",
      projectId: "project_1",
      actionId: "action_1",
      actionType: "write_file",
      status: "success",
      summary: "ok",
      createdAt: "2026-06-25T10:02:00.000Z",
    });
    brain.validationResults.push({
      id: "validation_1",
      runId: "run_1",
      projectId: "project_1",
      command: "npm test",
      status: "passed",
      summary: "Validation passed",
      importantLines: [],
      createdAt: "2026-06-25T10:03:00.000Z",
    });

    const run = reconstructCurrentTaskRunFromBrain({ brain, projectId: "project_1" });

    expect(run).not.toBeNull();
    expect(run?.actionIds).toEqual(["action_1"]);
    expect(run?.resultIds).toEqual(["result_1"]);
    expect(run?.status).toBe("waiting_for_approval");
    expect(run?.accessProfileId).toBe("full_access");
    expect(run?.validationSummary).toBe("Validation passed");
  });

  it("uses explicit file change action ids instead of parsing the file change id", () => {
    const brain = createBrain();
    brain.agentRuns.push({
      id: "run_1",
      projectId: "project_1",
      instruction: "edit file",
      intent: "code",
      mode: "default",
      status: "waiting_for_approval",
      summary: "Waiting for approval.",
      createdAt: "2026-06-25T10:00:00.000Z",
      updatedAt: "2026-06-25T10:05:00.000Z",
    });
    brain.fileChangeProposals.push({
      id: "file_change_legacy_wrong_id",
      actionId: "action_real",
      runId: "run_1",
      projectId: "project_1",
      kind: "modify",
      relativePath: "src/App.tsx",
      absolutePath: "C:/repo/src/App.tsx",
      reason: "edit",
      risk: "medium",
      status: "proposed",
      createdAt: "2026-06-25T10:01:00.000Z",
    });

    const run = reconstructCurrentTaskRunFromBrain({ brain, projectId: "project_1" });

    expect(run?.actionIds).toEqual(["action_real"]);
  });

  it("does not reconstruct interrupted runs as actively executing current runs", () => {
    const brain = createBrain();
    brain.agentRuns.push({
      id: "run_interrupted",
      projectId: "project_1",
      instruction: "resume later",
      intent: "code",
      mode: "autonomous",
      status: "interrupted",
      summary: "Recovered as interrupted.",
      createdAt: "2026-06-25T10:00:00.000Z",
      updatedAt: "2026-06-25T10:05:00.000Z",
    });

    expect(reconstructCurrentTaskRunFromBrain({ brain, projectId: "project_1" })).toBeNull();
    expect(isRunActivelyExecuting("interrupted")).toBe(false);
    expect(isRunActivelyExecuting("running")).toBe(true);
  });

  it("reports unresolved current run references for strict recovery evidence", () => {
    expect(
      findUnresolvedWorkflowReferences({
        currentActionIds: ["action_1", "missing"],
        actions: [
          {
            id: "action_1",
            projectId: "project_1",
            type: "read_file",
            title: "Read",
            reason: "Inspect",
            status: "pending",
            validationMessage: "ok",
            createdAt: "2026-06-25T10:00:00.000Z",
          },
        ],
        fileChanges: [{ id: "file_change_action_1", actionId: "action_1" }],
        results: [
          {
            id: "result_1",
            projectId: "project_1",
            actionId: "missing_result",
            actionType: "read_file",
            status: "success",
            summary: "ok",
            createdAt: "2026-06-25T10:00:01.000Z",
          },
        ],
      }),
    ).toEqual(["currentRun.actionId missing: missing", "toolResult.actionId missing: missing_result"]);
  });

  it("detects existing terminal summary and terminal completion audits", () => {
    const brain = createBrain();
    brain.runAuditEvents.push(
      {
        id: "audit_summary",
        runId: "run_1",
        projectId: "project_1",
        type: "final_summary_created",
        message: "done",
        createdAt: "2026-06-25T10:00:00.000Z",
      },
      {
        id: "audit_done",
        runId: "run_1",
        projectId: "project_1",
        type: "run_completed",
        message: "done",
        createdAt: "2026-06-25T10:00:01.000Z",
      },
    );

    expect(hasFinalSummaryAuditEvent(brain.runAuditEvents, "run_1")).toBe(true);
    expect(hasTerminalAuditEvent(brain.runAuditEvents, "run_1")).toBe(true);
  });

  it("detects project selection drift for an active run", () => {
    const drift = hasProjectSelectionDrift({
      currentRun: {
        id: "run_1",
        projectId: "project_a",
        intent: "code",
        instruction: "edit file",
        mode: "default",
        accessProfileId: "ask_for_approval",
        agentStatus: "planning",
        status: "planning",
        actionIds: [],
        auditEvents: [],
        fileChanges: [],
        resultIds: [],
        createdTaskIds: [],
        retryCount: 0,
        startedAt: "2026-06-25T10:00:00.000Z",
        lastActivityAt: "2026-06-25T10:00:00.000Z",
      },
      selectedProjectId: "project_b",
    });

    expect(drift).toBe(true);
  });
});
