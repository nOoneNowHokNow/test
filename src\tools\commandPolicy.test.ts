import { describe, expect, it } from "vitest";
import { classifyCommand, isValidationCommand } from "./commandPolicy";

describe("command policy", () => {
  it("classifies validation commands as low-risk", () => {
    expect(classifyCommand("npm test")).toMatchObject({
      kind: "validation",
      risk: "low",
      allowedInApproveForMe: true,
    });
    expect(isValidationCommand("cargo check")).toBe(true);
    expect(classifyCommand("npm run build")).toMatchObject({
      kind: "validation",
      allowedInApproveForMe: true,
    });
  });

  it("classifies git status and diff as read-only git", () => {
    expect(classifyCommand("git status").kind).toBe("read_only_git");
    expect(classifyCommand("git diff").kind).toBe("read_only_git");
  });

  it("classifies package installs as high-risk package changes", () => {
    expect(classifyCommand("npm install")).toMatchObject({
      kind: "package_install",
      allowedInApproveForMe: false,
      requiresExplicitApproval: true,
    });
    expect(classifyCommand("pnpm add react")).toMatchObject({ risk: "high" });
    expect(classifyCommand("yarn add react")).toMatchObject({ kind: "package_install" });
    expect(classifyCommand("bun add react")).toMatchObject({ kind: "package_install" });
  });

  it("classifies curl and wget as network commands", () => {
    expect(classifyCommand("curl https://example.com")).toMatchObject({
      kind: "network",
      risk: "high",
      allowedInApproveForMe: false,
    });
    expect(classifyCommand("wget https://example.com").kind).toBe("network");
    expect(classifyCommand("Invoke-WebRequest https://example.com").kind).toBe("network");
    expect(classifyCommand("iwr https://example.com").kind).toBe("network");
  });

  it("classifies git write and destructive commands conservatively", () => {
    expect(classifyCommand("git push origin main")).toMatchObject({ kind: "git_write" });
    expect(classifyCommand("git clean -fd")).toMatchObject({
      kind: "destructive",
      allowedInApproveForMe: false,
    });
    expect(classifyCommand("git reset --hard HEAD")).toMatchObject({
      kind: "destructive",
      risk: "critical",
      blockedByDefault: true,
    });
    expect(classifyCommand("rm -rf dist").kind).toBe("destructive");
    expect(classifyCommand("del /s /q dist").kind).toBe("destructive");
  });

  it("blocks chained commands by default", () => {
    expect(classifyCommand("npm test && npm install")).toMatchObject({
      kind: "unknown",
      risk: "high",
      blockedByDefault: true,
    });
    expect(classifyCommand("npm test > out.txt")).toMatchObject({ blockedByDefault: true });
    expect(classifyCommand("npm test < input.txt")).toMatchObject({ blockedByDefault: true });
    expect(classifyCommand("cmd /c npm test")).toMatchObject({ blockedByDefault: true });
    expect(classifyCommand("powershell npm test")).toMatchObject({ blockedByDefault: true });
  });
});
