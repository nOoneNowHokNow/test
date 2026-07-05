import { describe, expect, it } from "vitest";
import {
  canTransitionAgentRunStatus,
  createAgentPlan,
  isDurableAgentRunTerminal,
  mapAgentRunStatusToDurableStatus,
  transitionAgentRunStatus,
} from "./agentStateMachine";
import { toProjectRelativePath } from "./projectContextFiles";
import { selectRepoContext } from "./repoContextSelector";
import { analyzeToolExecutionFailure, analyzeValidationFailure } from "./testAnalyzer";
import { createValidationLoopPlan, shouldStopRetrying, summarizeToolValidationResult } from "./validationLoop";
import { getTemplateAvailabilityMessage, suggestProjectTemplateId } from "../projectTemplates";

describe("core agent loop integration helpers", () => {
  it("transitions through classify, context, plan, propose, apply, validate, done", () => {
    const flow = [
      ["idle", "classifying"],
      ["classifying", "resolving_project"],
      ["resolving_project", "selecting_context"],
      ["selecting_context", "planning"],
      ["planning", "proposing_changes"],
      ["proposing_changes", "applying_changes"],
      ["applying_changes", "validating"],
      ["validating", "summarizing"],
      ["summarizing", "done"],
    ] as const;

    for (const [from, to] of flow) {
      expect(canTransitionAgentRunStatus(from, to)).toBe(true);
      expect(
        transitionAgentRunStatus({
          from,
          to,
          projectId: "project_1",
          runId: "run_1",
        }).message,
      ).toBeTruthy();
    }
  });

  it("maps every transient agent run status to an explicit durable status", () => {
    const statuses = [
      "idle",
      "classifying",
      "resolving_project",
      "selecting_context",
      "planning",
      "proposing_changes",
      "waiting_for_approval",
      "applying_changes",
      "validating",
      "analyzing_failure",
      "retrying",
      "summarizing",
      "done",
      "failed",
    ] as const;

    expect(statuses.map((status) => mapAgentRunStatusToDurableStatus(status))).toEqual([
      "created",
      "classifying",
      "classifying",
      "selecting_context",
      "planning",
      "proposing_changes",
      "waiting_for_approval",
      "applying_changes",
      "validating",
      "validating",
      "proposing_changes",
      "summarizing",
      "done",
      "failed",
    ]);
    expect(isDurableAgentRunTerminal("done")).toBe(true);
    expect(isDurableAgentRunTerminal("failed")).toBe(true);
    expect(isDurableAgentRunTerminal("interrupted")).toBe(true);
    expect(isDurableAgentRunTerminal("validating")).toBe(false);
  });

  it("creates a short user-facing plan", () => {
    const plan = createAgentPlan({
      intent: "fix_bug",
      projectId: "project_1",
      risk: "medium",
      runId: "run_1",
      task: "fix save button",
    });

    expect(plan.steps).toHaveLength(3);
    expect(plan.needsApproval).toBe(true);
    expect(JSON.stringify(plan)).not.toContain("raw");
  });

  it("selects context while ignoring generated and secret paths", () => {
    const selection = selectRepoContext({
      task: "fix UI layout button overlap",
      intent: "fix_bug",
      projectRoot: "C:/repo",
      projectFiles: [
        "src/features/task-workspace/TaskConversationView.tsx",
        "src/styles.css",
        "node_modules/react/index.js",
        "dist/assets/index.js",
        ".git/config",
        ".env",
      ],
    });

    expect(selection.selectedFiles.map((file) => file.path)).toContain(
      "src/features/task-workspace/TaskConversationView.tsx",
    );
    expect(selection.selectedFiles.some((file) => file.path.includes("node_modules"))).toBe(false);
    expect(selection.selectedFiles.some((file) => file.path.includes(".env"))).toBe(false);
  });

  it("detects safe validation commands from package scripts only", () => {
    const plan = createValidationLoopPlan({
      mode: "default",
      projectId: "project_1",
      runId: "run_1",
      packageJsonText: JSON.stringify({
        scripts: {
          test: "vitest run",
          build: "tsc && vite build",
          install: "npm install",
        },
      }),
    });

    expect(plan.commands.map((item) => item.command)).toEqual(
      expect.arrayContaining(["npm test", "npm run build"]),
    );
    expect(plan.commands.some((item) => item.command.includes("install"))).toBe(false);
    expect(plan.maxRetries).toBe(2);
  });

  it("detects package scripts when package.json has a UTF-8 BOM", () => {
    const plan = createValidationLoopPlan({
      mode: "default",
      projectId: "project_1",
      runId: "run_1",
      packageJsonText: `\uFEFF${JSON.stringify({ scripts: { test: "vitest run" } })}`,
    });

    expect(plan.commands.map((item) => item.command)).toEqual(["npm test"]);
  });

  it("detects safe validation candidates only from actual project manifests and package scripts", () => {
    const plan = createValidationLoopPlan({
      mode: "quality",
      projectId: "project_1",
      runId: "run_1",
      filePaths: ["package.json", "src/App.tsx", "Cargo.toml"],
      packageJsonText: JSON.stringify({ scripts: { build: "vite build" } }),
    });

    expect(plan.commands.map((item) => item.command)).toEqual(
      expect.arrayContaining(["npm run build", "cargo check", "cargo test"]),
    );
    expect(plan.commands.map((item) => item.command)).not.toContain("npm test");
    expect(plan.maxRetries).toBe(3);
    expect(plan.safe).toBe(true);
  });

  it("does not guess cargo or npm validation for unknown or static projects", () => {
    expect(
      createValidationLoopPlan({
        mode: "default",
        projectId: "project_1",
        runId: "run_1",
        filePaths: ["index.html", "styles.css"],
      }).commands,
    ).toEqual([]);
    expect(
      createValidationLoopPlan({
        mode: "default",
        projectId: "project_1",
        runId: "run_1",
        filePaths: [],
      }).summary,
    ).toContain("No safe validation command");
  });

  it("does not return Cluex source files when project files are unavailable", () => {
    const selection = selectRepoContext({
      task: "fix command runner",
      intent: "fix_bug",
      projectRoot: "C:/users/admin/projects/customer-app",
      projectFiles: undefined,
    });

    expect(selection.selectedFiles).toEqual([]);
    expect(selection.warning).toMatch(/Project file scanning/i);
    expect(selection.summary).toContain("did not use its own source tree");
  });

  it("shows empty-project message when project file list is empty", () => {
    const selection = selectRepoContext({
      task: "create a file",
      intent: "create_feature",
      projectRoot: "C:/users/admin/projects/customer-app",
      projectFiles: [],
    });

    expect(selection.selectedFiles).toEqual([]);
    expect(selection.warning).toBe("Project folder is empty.");
    expect(selection.summary).toContain("Project folder is empty.");
  });

  it("handles active project file lists without Cluex-specific fallbacks", () => {
    const staticSelection = selectRepoContext({
      task: "fix layout button",
      intent: "fix_bug",
      projectRoot: "C:/site",
      projectFiles: ["index.html", "styles.css", "dist/index.js", ".git/config"],
    });
    expect(staticSelection.selectedFiles.map((file) => file.path)).toEqual(
      expect.arrayContaining(["index.html", "styles.css"]),
    );
    expect(staticSelection.selectedFiles.some((file) => file.path.includes("dist"))).toBe(false);

    const rustSelection = selectRepoContext({
      task: "fix backend error",
      intent: "fix_bug",
      projectRoot: "C:/rust-app",
      projectFiles: ["Cargo.toml", "src/main.rs", "target/debug/app"],
    });
    expect(rustSelection.selectedFiles.map((file) => file.path)).toEqual(
      expect.arrayContaining(["Cargo.toml", "src/main.rs"]),
    );

    const pythonSelection = selectRepoContext({
      task: "fix api endpoint",
      intent: "fix_bug",
      projectRoot: "C:/python-app",
      projectFiles: ["requirements.txt", "app.py", ".venv/Lib/site.py"],
    });
    expect(pythonSelection.selectedFiles.map((file) => file.path)).toEqual(
      expect.arrayContaining(["requirements.txt", "app.py"]),
    );
    expect(pythonSelection.selectedFiles.some((file) => file.path.includes(".venv"))).toBe(false);
  });

  it("converts scanned absolute files only when they are inside the active project root", () => {
    expect(
      toProjectRelativePath("C:/projects/app", {
        path: "C:/projects/app/src/main.ts",
        isDir: false,
        sizeBytes: 10,
      }),
    ).toBe("src/main.ts");
    expect(
      toProjectRelativePath("C:/projects/app", {
        path: "C:/Users/ADMIN/Documents/cluex/src/App.tsx",
        isDir: false,
        sizeBytes: 10,
      }),
    ).toBeNull();
  });

  it("analyzes validation failures and bounds retry", () => {
    const analysis = analyzeValidationFailure({
      command: "npm test",
      exitCode: 1,
      timedOut: false,
      stderr: "FAIL src/App.test.tsx\nExpected true received false",
      stdout: "",
    });

    expect(analysis.likelyFiles).toContain("src/App.test.tsx");
    expect(analysis.likelyCause).toMatch(/assertion|test/i);
    expect(
      shouldStopRetrying({
        attempt: 2,
        maxRetries: 2,
        proposedFileChanges: 1,
        safeCommand: true,
        approvalRequired: false,
      }),
    ).toMatchObject({ stop: true });
  });

  it("summarizes tool execution validation results and analyzes failures", () => {
    const action = { command: "npm test" };
    const result = {
      id: "result_1",
      projectId: "project_1",
      actionId: "tool_1",
      actionType: "run_command" as const,
      status: "error" as const,
      summary: "npm test failed",
      output: "FAIL src/App.test.tsx\nExpected true received false",
      createdAt: "2026-06-14T00:00:00.000Z",
    };

    expect(summarizeToolValidationResult(result, action)).toContain("Validation failed: npm test");
    expect(analyzeToolExecutionFailure(result, action)).toMatchObject({
      command: "npm test",
      likelyFiles: ["src/App.test.tsx"],
    });
  });

  it("does not duplicate validation failure prefixes", () => {
    expect(
      summarizeToolValidationResult(
        {
          id: "result_1",
          projectId: "project_1",
          actionId: "tool_1",
          actionType: "run_command",
          status: "error",
          summary: "Validation failed: npm test",
          createdAt: "2026-06-14T00:00:00.000Z",
        },
        { command: "npm test" },
      ),
    ).toBe("Validation failed: npm test.");
  });

  it("selects enabled project templates deterministically", () => {
    expect(suggestProjectTemplateId("สร้าง todo app ด้วย React")).toBe("react_vite_ts");
    expect(suggestProjectTemplateId("static html page")).toBe("static_html");
    expect(suggestProjectTemplateId("python fastapi backend")).toBe("python_fastapi");
    expect(getTemplateAvailabilityMessage("python_fastapi")).toContain("enabled");
    expect(getTemplateAvailabilityMessage("python_fastapi")).toContain("will not install");
  });
});
