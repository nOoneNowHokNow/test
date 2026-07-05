import { describe, expect, it } from "vitest";
import type { ToolActionProposal } from "../../types";
import {
  createConversationActivityItems,
  createApprovalCardModel,
  createCurrentTaskRun,
  createTaskProgressSteps,
  getCurrentRunRecords,
  getTaskPanelVisibility,
  getVisibleActionsForIntent,
  summarizeAutomaticParseResult,
} from "./taskRunState";

const pendingWrite: ToolActionProposal = {
  id: "tool_1",
  projectId: "project_1",
  type: "write_file",
  title: "Write file",
  path: "C:/repo/src/App.tsx",
  contentPreview: "content",
  reason: "Implement requested UI.",
  status: "pending",
  validationMessage: "Ready",
  permissionRisk: "medium",
  createdAt: "2026-06-14T00:00:00.000Z",
};

const oldWrite: ToolActionProposal = {
  ...pendingWrite,
  id: "tool_old",
  title: "Old write",
};

describe("task run UX state", () => {
  it("creates code intent current run state", () => {
    expect(
      createCurrentTaskRun({
        accessProfileId: "ask_for_approval",
        id: "run_test",
        instruction: "Add tests",
        intent: "code",
        mode: "default",
        projectId: "project_1",
      }),
    ).toMatchObject({
      accessProfileId: "ask_for_approval",
      actionIds: [],
      createdTaskIds: [],
      id: "run_test",
      intent: "code",
      mode: "default",
      projectId: "project_1",
      status: "understanding",
    });
  });

  it("exposes queued approvals when ask responses are escalated", () => {
    expect(getVisibleActionsForIntent("ask", [pendingWrite])).toEqual([pendingWrite]);
    expect(getVisibleActionsForIntent("code", [pendingWrite])).toEqual([pendingWrite]);
  });

  it("scopes current run records away from old project tasks and actions", () => {
    const run = createCurrentTaskRun({
      accessProfileId: "ask_for_approval",
      id: "run_test",
      instruction: "Add tests",
      intent: "code",
      mode: "default",
      projectId: "project_1",
    });
    const scopedRun = {
      ...run,
      actionIds: ["tool_1"],
      createdTaskIds: ["task_current"],
      resultIds: ["result_current"],
    };

    const records = getCurrentRunRecords({
      run: scopedRun,
      actions: [oldWrite, pendingWrite],
      tasks: [
        {
          id: "task_old",
          projectId: "project_1",
          title: "Old task",
          description: "",
          mode: "build",
          status: "backlog",
          priority: "medium",
          risk: "medium",
          ownerRole: "Cluex Agent",
          validationCommands: [],
          resultSummary: "",
          createdAt: "2026-06-14T00:00:00.000Z",
          updatedAt: "2026-06-14T00:00:00.000Z",
        },
        {
          id: "task_current",
          projectId: "project_1",
          title: "Current task",
          description: "",
          mode: "build",
          status: "backlog",
          priority: "medium",
          risk: "medium",
          ownerRole: "Cluex Agent",
          validationCommands: [],
          resultSummary: "",
          createdAt: "2026-06-14T00:00:00.000Z",
          updatedAt: "2026-06-14T00:00:00.000Z",
        },
      ],
      results: [
        {
          id: "result_old",
          projectId: "project_1",
          actionId: "tool_old",
          actionType: "write_file",
          status: "success",
          summary: "old",
          createdAt: "2026-06-14T00:00:00.000Z",
        },
        {
          id: "result_current",
          projectId: "project_1",
          actionId: "tool_1",
          actionType: "write_file",
          status: "success",
          summary: "current",
          createdAt: "2026-06-14T00:00:00.000Z",
        },
      ],
    });

    expect(records.actions.map((action) => action.id)).toEqual(["tool_1"]);
    expect(records.tasks.map((task) => task.id)).toEqual(["task_current"]);
    expect(records.latestOutput?.id).toBe("result_current");
  });

  it("creates progress steps from run state", () => {
    const steps = createTaskProgressSteps({
      phase: "checking_permissions",
      hasPlan: true,
      pendingApprovals: 1,
      approvedOrQueuedActions: 1,
      commandResults: [],
      hasFinalOutput: false,
      hasError: false,
    });

    expect(steps.map((step) => step.label)).toEqual([
      "Understanding task",
      "Planning changes",
      "Checking permissions",
      "Applying safe changes / waiting for approval",
      "Running validation",
      "Summarizing result",
    ]);
    expect(steps.find((step) => step.id === "permissions")?.status).toBe("blocked");
  });

  it("creates plain-language approval card models", () => {
    expect(createApprovalCardModel(pendingWrite)).toMatchObject({
      title: "Cluex wants to edit 1 file",
      risk: "medium",
      detailLabel: "C:/repo/src/App.tsx",
    });
  });

  it("maps a waiting approval run into visible activity steps", () => {
    const run = {
      ...createCurrentTaskRun({
        accessProfileId: "ask_for_approval",
        id: "run_waiting",
        instruction: "Create index.html",
        intent: "code",
        mode: "default",
        projectId: "project_1",
      }),
      agentStatus: "waiting_for_approval" as const,
      status: "waiting_for_approval" as const,
    };

    const items = createConversationActivityItems({
      actions: [pendingWrite],
      commandResults: [],
      hasError: false,
      run,
    });

    expect(items.find((item) => item.id === "waiting_for_approval")?.status).toBe("running");
    expect(items.find((item) => item.id === "preparing_changes")?.status).toBe("done");
  });

  it("does not treat approved file changes as applied evidence", () => {
    const run = {
      ...createCurrentTaskRun({
        accessProfileId: "ask_for_approval",
        id: "run_approved_only",
        instruction: "Create index.html",
        intent: "code",
        mode: "default",
        projectId: "project_1",
      }),
      agentStatus: "waiting_for_approval" as const,
      fileChanges: [
        {
          id: "file_change_tool_1",
          runId: "run_approved_only",
          projectId: "project_1",
          kind: "create" as const,
          relativePath: "index.html",
          absolutePath: "C:/repo/index.html",
          reason: "Create landing page",
          risk: "low" as const,
          status: "approved" as const,
          createdAt: "2026-06-14T00:00:00.000Z",
        },
      ],
      status: "waiting_for_approval" as const,
    };

    const items = createConversationActivityItems({
      actions: [{ ...pendingWrite, status: "approved" }],
      commandResults: [],
      hasError: false,
      run,
    });

    expect(items.find((item) => item.id === "applying_changes")?.detail).toBe("No changes applied yet.");
    expect(items.find((item) => item.id === "applying_changes")?.status).toBe("waiting");
  });

  it("hides empty panels when no content exists", () => {
    expect(
      getTaskPanelVisibility({
        tasksCount: 0,
        actions: [],
        commandResults: [],
      }),
    ).toEqual({
      showPlan: false,
      showApprovals: false,
      showDiff: false,
      showTerminal: false,
      showOutput: false,
    });
  });

  it("summarizes automatic parsing without exposing JSON", () => {
    expect(
      summarizeAutomaticParseResult({
        planCreated: true,
        actionReview: {
          summary: "ok",
          requiresApproval: true,
          proposals: [pendingWrite],
          invalidActions: [],
        },
        queuedActionCount: 1,
      }),
    ).toContain("Plan created automatically.");
  });
});
