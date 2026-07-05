import { describe, expect, it } from "vitest";

import {
  assertCommandTransition,
  createValidationPlanCommandRecords,
  createValidationAggregateStatus,
  isTerminalCommandState,
  materializeApprovedCommandProposal,
} from "./commandLifecycle";
import type { ToolActionProposal, ValidationPlanCommandRecord } from "./types";

function createCommandAction(overrides: Partial<ToolActionProposal> = {}): ToolActionProposal {
  return {
    id: "tool_1",
    projectId: "project_1",
    runId: "run_1",
    type: "run_command",
    title: "Run tests",
    command: "npm test",
    executable: "npm",
    argv: ["test"],
    cwd: "C:\\workspace",
    reason: "Validate project",
    status: "approved",
    validationMessage: "Ready",
    createdAt: "2026-06-28T00:00:00.000Z",
    ...overrides,
  };
}

function createPlanCommand(
  overrides: Partial<ValidationPlanCommandRecord> = {},
): ValidationPlanCommandRecord {
  return {
    id: "plan_command_1",
    validationPlanId: "plan_1",
    command: "npm test",
    executable: "npm",
    argv: ["test"],
    cwd: "C:\\workspace",
    grounding: ["package.json"],
    selectionReason: "package.json test script",
    riskClass: "low",
    status: "pending",
    kind: "test",
    selected: true,
    ordinal: 0,
    createdAt: "2026-06-28T00:00:00.000Z",
    updatedAt: "2026-06-28T00:00:00.000Z",
    ...overrides,
  };
}

describe("commandLifecycle", () => {
  it("materializes approved command proposals with durable defaults", () => {
    const action = materializeApprovedCommandProposal(createCommandAction());
    expect(action.executionStatus).toBe("approved");
    expect(action.timeoutMs).toBe(120_000);
    expect(action.maxOutputBytes).toBe(64_000);
    expect(action.executionAttempt).toBe(0);
    expect(action.updatedAt).toBeTruthy();
  });

  it("rejects invalid terminal-to-executing transition", () => {
    expect(() => assertCommandTransition("succeeded", "executing")).toThrow(
      /Invalid command state transition/i,
    );
  });

  it("recognizes terminal command states", () => {
    expect(isTerminalCommandState("failed")).toBe(true);
    expect(isTerminalCommandState("approved")).toBe(false);
  });

  it("aggregates validation status truthfully", () => {
    expect(
      createValidationAggregateStatus({
        selectedCommands: [createPlanCommand({ status: "passed" })],
      }),
    ).toBe("passed");
    expect(
      createValidationAggregateStatus({
        selectedCommands: [createPlanCommand({ status: "failed" })],
      }),
    ).toBe("failed");
    expect(
      createValidationAggregateStatus({
        selectedCommands: [createPlanCommand({ status: "timed_out" })],
      }),
    ).toBe("timed_out");
    expect(
      createValidationAggregateStatus({
        selectedCommands: [createPlanCommand({ status: "unavailable" })],
      }),
    ).toBe("unavailable");
    expect(
      createValidationAggregateStatus({
        selectedCommands: [],
      }),
    ).toBe("skipped");
  });

  it("uses required validation aggregation precedence", () => {
    expect(
      createValidationAggregateStatus({
        selectedCommands: [
          createPlanCommand({ id: "a", status: "failed" }),
          createPlanCommand({ id: "b", status: "timed_out" }),
        ],
      }),
    ).toBe("timed_out");
    expect(
      createValidationAggregateStatus({
        selectedCommands: [
          createPlanCommand({ id: "a", status: "failed" }),
          createPlanCommand({ id: "b", status: "skipped_after_error" }),
        ],
      }),
    ).toBe("error");
    expect(
      createValidationAggregateStatus({
        selectedCommands: [
          createPlanCommand({ id: "a", status: "unavailable" }),
          createPlanCommand({ id: "b", status: "passed" }),
        ],
      }),
    ).toBe("error");
    expect(
      createValidationAggregateStatus({
        selectedCommands: [
          createPlanCommand({ id: "a", status: "interrupted" }),
          createPlanCommand({ id: "b", status: "failed" }),
        ],
      }),
    ).toBe("interrupted");
    expect(
      createValidationAggregateStatus({
        selectedCommands: [createPlanCommand({ status: "not_started" })],
      }),
    ).toBe("running");
  });

  it("creates deterministic validation plan command records with max-three execution selection", () => {
    const planned = createValidationPlanCommandRecords({
      candidates: [
        { id: "a", command: "npm test", executable: "npm", argv: ["test"], reason: "test script" },
        { id: "b", command: "npm run build", executable: "npm", argv: ["run", "build"], reason: "build script" },
        { id: "c", command: "npm audit", executable: "npm", argv: ["audit"], reason: "audit" },
        { id: "d", command: "npm run lint", executable: "npm", argv: ["run", "lint"], reason: "lint" },
      ],
      fallbackCwd: "C:\\workspace",
      runId: "run_1",
      timestamp: "2026-06-28T00:00:00.000Z",
      validationPlanId: "plan_1",
    });

    expect(planned.commands.map((command) => command.ordinal)).toEqual([0, 1, 2, 3]);
    expect(planned.commands.filter((command) => command.selected)).toHaveLength(3);
    expect(planned.selectedCommandIds).toEqual(["a", "b", "c"]);
    expect(planned.commands[3]).toMatchObject({
      selected: false,
      status: "excluded",
      exclusionReason: "command_limit_reached",
    });
    expect(planned.excluded).toEqual([{ command: "npm run lint", reason: "command_limit_reached" }]);
  });
});
