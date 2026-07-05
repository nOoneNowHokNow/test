import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("R3 closure artifacts", () => {
  it("R3 closure report uses required sections without claiming full Pass A closure", () => {
    const report = fs.readFileSync(
      path.resolve(process.cwd(), "CODEX_WAVE_01_PASS_A_DEEP_REMEDIATION_A_R3_CLOSURE_REPORT.md"),
      "utf8",
    );
    const requiredSections = [
      "0. Recommended engine and reasoning level",
      "1. Executive summary",
      "2. R2 independent-review findings",
      "3. A08 unsupported-command AgentRun terminalization",
      "4. A14 awaited durable finalization",
      "5. A16 execution-layer evidence binding",
      "6. A17 canonical C-case correction",
      "7. Regression status A01-A18",
      "8. Source-tree validation",
      "9. Clean-extraction validation",
      "10. Evidence registry and raw logs",
      "11. Task-gate negative tests",
      "12. Package integrity and portability",
      "13. ZIP path and SHA256",
      "14. Remaining Task A blockers",
      "15. Final Task A verdict",
      "16. Next approved step",
    ];

    for (const section of requiredSections) {
      expect(report).toContain(`## ${section}`);
    }
    expect(report).toContain("This report does not claim that complete Wave 1 Pass A is closed.");
    expect(report).not.toContain("Complete Wave 1 Pass A: CLOSED");
  });
});
