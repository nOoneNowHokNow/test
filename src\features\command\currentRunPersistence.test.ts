import { describe, expect, it } from "vitest";
import { createSkippedValidationRecord, createValidationRecord } from "./currentRunPersistence";
import { createCurrentTaskRun } from "../task-workspace/taskRunState";

describe("currentRunPersistence", () => {
  const project = {
    id: "project_1",
    name: "Project 1",
    description: "Test project",
    rootPath: "C:/repo",
    status: "planning" as const,
    createdAt: "2026-06-14T00:00:00.000Z",
    updatedAt: "2026-06-14T00:00:00.000Z",
  };

  it("creates an explicit skipped validation record", () => {
    const run = createCurrentTaskRun({
      accessProfileId: "ask_for_approval",
      id: "run_validation_skip",
      instruction: "Write a static HTML file",
      intent: "code",
      mode: "default",
      projectId: "project_1",
    });

    const record = createSkippedValidationRecord({
      project,
      reason: "no safe project validation command detected",
      run,
    });

    expect(record.status).toBe("skipped");
    expect(record.command).toBe("validation skipped");
    expect(record.summary).toContain("Validation skipped:");
    expect(record.importantLines).toEqual(["no safe project validation command detected"]);
  });

  it("persists the native command exit code on validation records", () => {
    const run = createCurrentTaskRun({
      accessProfileId: "full_access",
      id: "run_validation_failed",
      instruction: "Run validation",
      intent: "code",
      mode: "default",
      projectId: "project_1",
    });

    const record = createValidationRecord({
      action: {
        id: "validation_action_run_validation_failed",
        projectId: "project_1",
        type: "run_command",
        title: "npm test",
        command: "npm test",
        cwd: "C:/repo",
        reason: "package.json defines a test script.",
        status: "failed",
        validationMessage: "package.json defines a test script.",
        createdAt: "2026-06-14T00:00:01.000Z",
      },
      project,
      result: {
        id: "validation_result_run_validation_failed",
        projectId: "project_1",
        actionId: "validation_action_run_validation_failed",
        actionType: "run_command",
        status: "error",
        summary: "Validation failed: npm test",
        output: "W5_STDOUT",
        error: "W5_STDERR",
        exitCode: 7,
        path: "C:/repo",
        createdAt: "2026-06-14T00:00:02.000Z",
      },
      run,
    });

    expect(record.exitCode).toBe(7);
    expect(record.outputPreview).toContain("W5_STDOUT");
    expect(record.outputPreview).toContain("W5_STDERR");
  });
});
