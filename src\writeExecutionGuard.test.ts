import { describe, expect, it } from "vitest";
import { evaluateWriteExecutionAgainstBaseline } from "./writeExecutionGuard";
import type { FileChangeProposal } from "./types";

const baseChange: FileChangeProposal = {
  id: "file_change_action_1",
  runId: "run_1",
  projectId: "project_1",
  kind: "modify",
  relativePath: "src/App.tsx",
  absolutePath: "C:/repo/src/App.tsx",
  beforeContent: "old",
  afterContent: "new",
  reason: "update",
  risk: "medium",
  status: "approved",
  createdAt: "2026-06-25T10:00:00.000Z",
};

describe("writeExecutionGuard", () => {
  it("blocks stale approval when observed content drifted", () => {
    expect(
      evaluateWriteExecutionAgainstBaseline({
        change: baseChange,
        observation: { exists: true, content: "changed elsewhere" },
      }),
    ).toMatchObject({ mode: "blocked" });
  });

  it("reconciles when observed content already matches the proposal", () => {
    expect(
      evaluateWriteExecutionAgainstBaseline({
        change: baseChange,
        observation: { exists: true, content: "new" },
      }),
    ).toMatchObject({ mode: "reconciled" });
  });

  it("allows the write when baseline still matches", () => {
    expect(
      evaluateWriteExecutionAgainstBaseline({
        change: baseChange,
        observation: { exists: true, content: "old" },
      }),
    ).toEqual({ mode: "proceed" });
  });

  it("allows create when the target is explicitly observed as missing", () => {
    expect(
      evaluateWriteExecutionAgainstBaseline({
        change: { ...baseChange, kind: "create", beforeContent: undefined },
        observation: { exists: false, errorKind: "not_found" },
      }),
    ).toEqual({ mode: "proceed" });
  });

  it("blocks create when an empty file already exists", () => {
    expect(
      evaluateWriteExecutionAgainstBaseline({
        change: { ...baseChange, kind: "create", beforeContent: undefined, afterContent: "new" },
        observation: { exists: true, content: "" },
      }),
    ).toMatchObject({ mode: "blocked" });
  });

  it("blocks create when a non-empty file already exists", () => {
    expect(
      evaluateWriteExecutionAgainstBaseline({
        change: { ...baseChange, kind: "create", beforeContent: undefined },
        observation: { exists: true, content: "existing" },
      }),
    ).toMatchObject({ mode: "blocked" });
  });

  it("blocks when a missing target cannot be verified as a not-found observation", () => {
    expect(
      evaluateWriteExecutionAgainstBaseline({
        change: { ...baseChange, kind: "create", beforeContent: undefined },
        observation: { exists: false, errorKind: "unknown" },
      }),
    ).toMatchObject({ mode: "blocked", message: expect.stringContaining("unknown") });
  });

  it("blocks permission denied observations", () => {
    expect(
      evaluateWriteExecutionAgainstBaseline({
        change: baseChange,
        observation: { exists: false, errorKind: "permission_denied" },
      }),
    ).toMatchObject({ mode: "blocked" });
  });

  it("blocks directory observations", () => {
    expect(
      evaluateWriteExecutionAgainstBaseline({
        change: baseChange,
        observation: { exists: true, errorKind: "is_directory" },
      }),
    ).toMatchObject({ mode: "blocked" });
  });

  it("blocks generic I/O observations", () => {
    expect(
      evaluateWriteExecutionAgainstBaseline({
        change: baseChange,
        observation: { exists: false, errorKind: "io_error" },
      }),
    ).toMatchObject({ mode: "blocked", message: expect.stringContaining("io_error") });
  });

  it("blocks modify when no baseline was captured", () => {
    expect(
      evaluateWriteExecutionAgainstBaseline({
        change: { ...baseChange, beforeContent: undefined },
        observation: { exists: true, content: "old" },
      }),
    ).toMatchObject({ mode: "blocked" });
  });
});
