import { describe, expect, it } from "vitest";
import { classifySecurityRisk } from "./securityRiskClassifier";

describe("security risk classifier", () => {
  it("classifies auth/login as high risk", () => {
    expect(classifySecurityRisk("change login session flow")).toEqual(
      expect.arrayContaining([expect.objectContaining({ category: "auth", severity: "high" })]),
    );
  });

  it("classifies env and secret paths as critical", () => {
    expect(classifySecurityRisk("read config", [".env.local"])).toEqual(
      expect.arrayContaining([expect.objectContaining({ category: "secret", severity: "critical" })]),
    );
  });

  it("classifies checkout and payment as high risk", () => {
    expect(classifySecurityRisk("update checkout payment billing")).toEqual(
      expect.arrayContaining([expect.objectContaining({ category: "payment", severity: "high" })]),
    );
  });

  it("classifies command execution and path traversal as high risk", () => {
    const findings = classifySecurityRisk("add command execution with path traversal");
    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ category: "command_injection", severity: "high" }),
        expect.objectContaining({ category: "path_traversal", severity: "high" }),
      ]),
    );
  });

  it("classifies normal UI text changes as low risk", () => {
    expect(classifySecurityRisk("change button label text")).toEqual([
      expect.objectContaining({ category: "unknown", severity: "low" }),
    ]);
  });
});

