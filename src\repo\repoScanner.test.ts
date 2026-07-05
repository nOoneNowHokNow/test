import { describe, expect, it } from "vitest";
import { shouldIgnoreRepoPath } from "./ignoreRules";
import { selectRepoContext } from "../agents/repoContextSelector";
import { createOnboardingSummary } from "./onboardingSummary";
import { createRepoMapFromInputs } from "./repoScanner";

const filePaths = [
  "package.json",
  "package-lock.json",
  "src/main.tsx",
  "src/App.tsx",
  "src/localAi.ts",
  "src/toolPermissions.ts",
  "src/tools/commandPolicy.ts",
  "src-tauri/src/lib.rs",
  "src-tauri/src/security/command_guard.rs",
  "src-tauri/target/debug/app.exe",
  ".env",
  "node_modules/react/index.js",
  "src/projectBrain.test.ts",
];

describe("repo context groundwork", () => {
  it("ignores generated and secret paths", () => {
    expect(shouldIgnoreRepoPath("node_modules/react/index.js")).toBe(true);
    expect(shouldIgnoreRepoPath("src-tauri/target/debug/app.exe")).toBe(true);
    expect(shouldIgnoreRepoPath(".env")).toBe(true);
    expect(shouldIgnoreRepoPath("src/App.tsx")).toBe(false);
  });

  it("detects npm scripts from package-json-like input", () => {
    const map = createRepoMapFromInputs({
      root: "C:/repo",
      filePaths,
      packageJson: {
        scripts: { test: "vitest run", build: "tsc && vite build" },
        dependencies: { react: "^18.0.0" },
      },
    });

    expect(map.packageManager).toBe("npm");
    expect(map.scripts.test).toBe("vitest run");
    expect(map.frontend.framework).toBe("react");
    expect(map.backend.kind).toBe("tauri");
    expect(map.tests.commandCandidates).toContain("npm test");
  });

  it("selects only provided active-project context files for command tasks", () => {
    const selection = selectRepoContext({
      task: "harden command runner execution",
      intent: "fix_bug",
      projectRoot: "C:/repo",
      projectFiles: filePaths,
    });

    expect(selection.selectedFiles.map((file) => file.path)).toEqual(
      expect.arrayContaining(["src/toolPermissions.ts", "src-tauri/src/security/command_guard.rs"]),
    );
  });

  it("creates onboarding summaries covering main surfaces", () => {
    const summary = createOnboardingSummary(
      createRepoMapFromInputs({
        root: "C:/repo",
        filePaths,
        packageJson: {
          scripts: { test: "vitest run" },
          dependencies: { react: "^18.0.0" },
        },
      }),
    );

    expect(summary).toContain("Frontend: react");
    expect(summary).toContain("Backend: tauri");
    expect(summary).toContain("Agent modules:");
    expect(summary).toContain("Storage modules:");
  });
});
