import { describe, expect, it } from "vitest";
import { applyProjectBrainRetention } from "./projectBrainRetention";
import type { ProjectBrainState } from "../types";
import { createEmptyProjectBrainState } from "./projectBrainRepository";

describe("Project Brain retention", () => {
  it("bounds historical records without deleting active workflow state", () => {
    const state: ProjectBrainState = {
      ...createEmptyProjectBrainState(),
      projects: [project("project_1")],
      conversations: Array.from({ length: 5 }, (_, index) => ({
        id: `conversation_${index}`,
        projectId: "project_1",
        title: `Conversation ${index}`,
        mode: "plan",
        createdAt: timestamp(index),
        updatedAt: timestamp(index),
      })),
      messages: Array.from({ length: 20 }, (_, index) => ({
        id: `message_${index}`,
        conversationId: `conversation_${index % 5}`,
        role: "assistant" as const,
        content: `message ${index}`,
        createdAt: timestamp(index),
      })),
      agentRuns: [
        {
          id: "run_active",
          projectId: "project_1",
          instruction: "keep me",
          intent: "code",
          mode: "default",
          status: "validating",
          summary: "",
          createdAt: timestamp(1),
          updatedAt: timestamp(1),
        },
        ...Array.from({ length: 10 }, (_, index) => ({
          id: `run_done_${index}`,
          projectId: "project_1",
          instruction: "old",
          intent: "ask" as const,
          mode: "default" as const,
          status: "done" as const,
          summary: "",
          createdAt: timestamp(index),
          updatedAt: timestamp(index),
        })),
      ],
      runAuditEvents: [
        {
          id: "audit_active",
          runId: "run_active",
          projectId: "project_1",
          type: "validation_requested",
          message: "active",
          createdAt: timestamp(1),
        },
        ...Array.from({ length: 20 }, (_, index) => ({
          id: `audit_done_${index}`,
          runId: `run_done_${index % 10}`,
          projectId: "project_1",
          type: "run_completed" as const,
          message: "done",
          createdAt: timestamp(index),
        })),
      ],
      toolActions: [
        {
          id: "action_active",
          projectId: "project_1",
          runId: "run_active",
          type: "run_command",
          title: "running validation",
          reason: "recovery critical",
          status: "approved",
          validationMessage: "",
          createdAt: timestamp(1),
          executionStatus: "executing",
        },
      ],
    };

    const retained = applyProjectBrainRetention(state, {
      maxActivityEvents: 2,
      maxCompletedRuns: 2,
      maxConversations: 2,
      maxMessages: 4,
      maxModelArtifacts: 2,
      maxRunAuditEvents: 3,
    });

    expect(retained.messages).toHaveLength(4);
    expect(retained.conversations).toHaveLength(2);
    expect(retained.agentRuns.map((run) => run.id)).toContain("run_active");
    expect(retained.agentRuns.filter((run) => run.status === "done")).toHaveLength(2);
    expect(retained.runAuditEvents.map((event) => event.id)).toContain("audit_active");
    expect(retained.toolActions).toHaveLength(1);
  });
});

function project(id: string) {
  return {
    id,
    name: id,
    description: "",
    rootPath: "C:/demo",
    status: "planning" as const,
    createdAt: timestamp(0),
    updatedAt: timestamp(0),
  };
}

function timestamp(index: number) {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
}
