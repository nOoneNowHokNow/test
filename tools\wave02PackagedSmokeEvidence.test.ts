import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const summaryPath = path.join(root, "validation-logs", "wave02-ollama-runtime", "packaged-smoke", "packaged-smoke-summary.json");

function readSummary() {
  return JSON.parse(fs.readFileSync(summaryPath, "utf8").replace(/^\uFEFF/, ""));
}

describe("Wave 2 packaged Ollama smoke evidence", () => {
  it("W2-21 packaged app connects to real Ollama", () => {
    const summary = readSummary();

    expect(summary.exe.sha256).toMatch(/^[A-F0-9]{64}$/);
    expect(summary.ollama.version).toBe("0.30.10");
    expect(summary.ollama.endpoint).toBe("http://127.0.0.1:11434");
    expect(summary.ollama.installedModelCount).toBeGreaterThan(0);
    expect(summary.selectedModel.id).toBe("qwen2.5-coder:3b");
    expect(summary.refreshConnection.passed).toBe(true);
    expect(summary.selectedModelTest.passed).toBe(true);
  });

  it("W2-22 packaged streaming and cancellation pass", () => {
    const summary = readSummary();

    expect(summary.normalPrompt.passed).toBe(true);
    expect(summary.normalPrompt.response).toContain("Cluex streams from local Ollama");
    expect(summary.cancellation.stopVisibleWhileActive).toBe(true);
    expect(summary.cancellation.passed).toBe(true);
    expect(summary.cancellation.terminalMessage).toContain("cancelled");
    expect(summary.cancellation.lateChunksAccepted).toBe(false);
    expect(summary.restart.passed).toBe(true);
    expect(summary.restart.selectedModelRestored).toBe(true);
    expect(summary.restart.completedResponseRemainsCompleted).toBe(true);
    expect(summary.restart.cancelledResponseRemainsCancelled).toBe(true);
    expect(summary.restart.noGenerationReplayed).toBe(true);
  });
});
