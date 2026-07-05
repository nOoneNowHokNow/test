import { describe, expect, it } from "vitest";
import { createValidationRun, inferValidationKind } from "./validationRuns";
import {
  canAutoRunValidationCommand,
  getMaxValidationFixAttempts,
  getValidationPolicyReason,
} from "./validationPolicy";

describe("validation run policy", () => {
  it("sets bounded fix attempts by mode", () => {
    expect(getMaxValidationFixAttempts("fast")).toBe(1);
    expect(getMaxValidationFixAttempts("default")).toBe(2);
    expect(getMaxValidationFixAttempts("quality")).toBe(3);
  });

  it("classifies validation command kinds", () => {
    expect(inferValidationKind("npm test")).toBe("test");
    expect(inferValidationKind("npm run build")).toBe("build");
    expect(inferValidationKind("npm run typecheck")).toBe("typecheck");
  });

  it("auto-runs only low-risk validation or read-only git commands", () => {
    expect(canAutoRunValidationCommand("npm test")).toBe(true);
    expect(canAutoRunValidationCommand("git status")).toBe(true);
    expect(canAutoRunValidationCommand("npm install")).toBe(false);
    expect(getValidationPolicyReason("npm install")).toContain("package_install");
  });

  it("creates running validation records", () => {
    expect(
      createValidationRun({
        id: "run_1",
        projectId: "project_1",
        command: "npm run build",
        startedAt: "2026-06-14T00:00:00.000Z",
      }),
    ).toMatchObject({
      id: "run_1",
      kind: "build",
      status: "running",
      stdoutPreview: "",
    });
  });
});

