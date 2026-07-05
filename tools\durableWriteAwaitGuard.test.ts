import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const guardedModules = [
  "src/App.tsx",
  "src/commandExecution.ts",
  "src/commandUiController.ts",
  "src/features/command/CommandCenter.tsx",
  "src/features/command/validationEntry.ts",
  "src/features/command/validationPlanOrchestrator.ts",
];

const forbiddenPatterns = [
  /void\s+onPersist/g,
  /void\s+repository\./g,
  /void\s+save[A-Z]/g,
  /void\s+update[A-Z]/g,
  /void\s+\(async\s*\(\)\s*=>/g,
  /void\s+applyApprovedWriteActionsAndFinalize/g,
  /void\s+finalizeResolvedApprovalRun/g,
  /void\s+executeApproved/g,
  /\.forEach\(async/g,
  /\.forEach\(onPersist/g,
];

describe("durable write await guard", () => {
  it("rejects workflow-critical fire-and-forget durable write patterns in command modules", () => {
    const violations: string[] = [];
    for (const modulePath of guardedModules) {
      const text = fs.readFileSync(path.resolve(process.cwd(), modulePath), "utf8");
      for (const pattern of forbiddenPatterns) {
        const matches = text.match(pattern) ?? [];
        for (const match of matches) {
          violations.push(`${modulePath}: ${match}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
