import { describe, expect, it } from "vitest";
import { hydrateFileChangeBaselines } from "./fileChangeBaselineHydration";
import { evaluateWriteExecutionAgainstBaseline } from "../../writeExecutionGuard";
import type { FileChangeProposal, ProjectRecord, ToolActionProposal } from "../../types";

const project: ProjectRecord = {
  id: "project_1",
  name: "Cluex",
  description: "test",
  rootPath: "C:/repo",
  status: "planning",
  createdAt: "2026-06-14T00:00:00.000Z",
  updatedAt: "2026-06-14T00:00:00.000Z",
};

const action: ToolActionProposal = {
  id: "tool_1",
  projectId: project.id,
  type: "write_file",
  title: "Write notes.txt",
  path: "C:/repo/notes.txt",
  contentPreview: "after",
  reason: "test",
  status: "pending",
  validationMessage: "ready",
  createdAt: "2026-06-14T00:00:00.000Z",
};

const change: FileChangeProposal = {
  id: "file_change_tool_1",
  runId: "run_old",
  projectId: project.id,
  actionId: action.id,
  kind: "create",
  relativePath: "notes.txt",
  absolutePath: "C:/repo/notes.txt",
  afterContent: "after",
  proposalContentHash: "hash",
  reason: "test",
  risk: "low",
  status: "proposed",
  createdAt: "2026-06-14T00:00:00.000Z",
};

describe("hydrateFileChangeBaselines", () => {
  it("turns an existing target write into a modify proposal with baseline content", async () => {
    const hydrated = await hydrateFileChangeBaselines({
      fileChanges: [change],
      project,
      proposals: [action],
      readTextFile: async () => ({ content: "before", path: "C:/repo/notes.txt" }),
      runId: "run_1",
    });

    expect(hydrated[0]).toMatchObject({
      absolutePath: "C:/repo/notes.txt",
      baselineStatus: "exists",
      beforeContent: "before",
      kind: "modify",
      runId: "run_1",
    });
  });

  it("keeps a missing target as a create proposal for stale-approval guards", async () => {
    const hydrated = await hydrateFileChangeBaselines({
      fileChanges: [change],
      project,
      proposals: [action],
      readTextFile: async () => {
        throw new Error("missing");
      },
      runId: "run_1",
    });

    expect(hydrated[0]).toMatchObject({
      baselineStatus: "missing",
      beforeContent: undefined,
      kind: "create",
      runId: "run_1",
    });
  });

  it("does not reclassify a persisted missing create baseline when the target appears later", async () => {
    const persistedCreate: FileChangeProposal = {
      ...change,
      baselineObservedAt: "2026-06-14T00:00:01.000Z",
      baselineStatus: "missing",
      kind: "create",
      status: "approved",
    };

    const hydrated = await hydrateFileChangeBaselines({
      fileChanges: [persistedCreate],
      project,
      proposals: [action],
      readTextFile: async () => ({ content: "", path: "C:/repo/notes.txt" }),
      runId: "run_1",
    });

    expect(hydrated[0]).toMatchObject({
      baselineStatus: "missing",
      beforeContent: undefined,
      kind: "create",
      runId: "run_1",
    });
  });

  it("blocks the packaged stale-create sequence after a missing target appears before approval", async () => {
    const proposalTime = await hydrateFileChangeBaselines({
      fileChanges: [change],
      project,
      proposals: [action],
      readTextFile: async () => {
        throw new Error("Path does not exist");
      },
      runId: "run_1",
    });
    const waitingForApproval = {
      ...proposalTime[0],
      status: "proposed" as const,
    };

    const approved = await hydrateFileChangeBaselines({
      fileChanges: [{ ...waitingForApproval, status: "approved" }],
      project,
      proposals: [{ ...action, status: "approved" }],
      readTextFile: async () => ({ content: "", path: "C:/repo/notes.txt" }),
      runId: "run_1",
    });
    const decision = evaluateWriteExecutionAgainstBaseline({
      change: approved[0],
      observation: { exists: true, content: "" },
    });

    expect(approved[0]).toMatchObject({
      baselineStatus: "missing",
      kind: "create",
      status: "approved",
    });
    expect(decision).toMatchObject({
      mode: "blocked",
      message: expect.stringContaining("A file already exists"),
    });
  });
});
