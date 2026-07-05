import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  classifyH1ModelResource,
  deriveOllamaModelCapabilities,
  distinctChatCapableModels,
} from "../src/hardware/h1ModelProfile";
import { applyProjectBrainRetention } from "../src/storage/projectBrainRetention";
import { createEmptyProjectBrainState } from "../src/storage/projectBrainRepository";
import { createBoundedArtifactRetryPlan, validateCodingArtifact } from "../src/agents/codingCapabilityGate";
import { buildRepoMap, getChangedIndexEntries, resolveProjectRoot } from "../src/projectIntelligence";
import type { KnownProjectFile } from "../src/projectIntelligence";
import type { OllamaModelMetadata } from "../src/ollamaProvider";

const root = process.cwd();
const hardwarePath = evidencePath("hardware/h1-profile.json");
const baselinePath = evidencePath("baseline/packaged-baseline.json");
const modelMetadataPath = evidencePath("models/installed-model-metadata-summary.json");
const modelComparisonPath = evidencePath("models/installed-model-comparison.json");
const dogfoodPath = evidencePath("dogfood/packaged-60-minute-dogfood.json");

describe("Wave 3 H1 acceptance evidence", () => {
  it("W3-01 real H1 profile is recorded", () => {
    const profile = readJson(hardwarePath);
    expect(profile.os.Caption).toMatch(/Windows/i);
    expect(profile.cpu.Name).toMatch(/Ryzen 5 4500/i);
    expect(Number(profile.os.TotalVisibleMemorySize)).toBeGreaterThan(15_000_000);
    expect(profile.gpu.Name).toMatch(/Radeon RX 570/i);
  });

  it("W3-02 installed model identities are verified", () => {
    const metadata = readJson(modelMetadataPath);
    expect(metadata).toEqual(expect.arrayContaining([
      expect.objectContaining({ model: "qwen2.5-coder:3b" }),
      expect.objectContaining({ model: "qwen2.5-coder:7b" }),
      expect.objectContaining({ model: "qwen3:4b" }),
      expect.objectContaining({ model: "gemma3:4b" }),
      expect.objectContaining({ model: "phi4-mini-reasoning:latest" }),
    ]));
    const qwenAliases = metadata.filter((item: { digestLine: string }) => item.digestLine.includes("f72c60cabf62"));
    expect(qwenAliases.length).toBeGreaterThan(1);
  });

  it("W3-03 packaged baseline is measured", () => {
    const baseline = readJson(baselinePath);
    expect(baseline.exeHash).toMatch(/^[A-F0-9]{64}$/);
    expect(baseline.cold.processSample.workingSet64).toBeGreaterThan(0);
    expect(baseline.warm.processSample.workingSet64).toBeGreaterThan(0);
    expect(baseline.sqliteSizeBytes).toBeGreaterThan(0);
  });

  it("W3-04 context preparation is bounded", () => {
    const resolution = resolveProjectRoot({ projectId: "p", inputPath: "C:/repo", entries: entries(["src/a.ts", "src/b.ts"]) });
    const map = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["src/a.ts", "src/b.ts"]),
      limits: { maxFiles: 1, maxTotalIndexedBytes: 10 },
    });
    expect(map.truncated).toBe(true);
    expect(map.truncationReason).toMatch(/maximum/i);
  });

  it("W3-05 incremental indexing works", () => {
    const resolution = resolveProjectRoot({ projectId: "p", inputPath: "C:/repo", entries: entries(["src/a.ts"]) });
    const first = buildRepoMap({ rootResolution: resolution, entries: entries(["src/a.ts"]), fileTextByPath: { "src/a.ts": "export const a = 1;" } });
    const second = buildRepoMap({
      rootResolution: resolution,
      entries: entries(["src/a.ts", "src/b.ts"]),
      fileTextByPath: { "src/b.ts": "export const b = 1;" },
      previousMap: first,
    });
    expect(getChangedIndexEntries(first, second).map((entry) => entry.relativePath)).toEqual(["src/b.ts"]);
  });

  it("W3-06 history and logs are bounded", () => {
    const state = {
      ...createEmptyProjectBrainState(),
      projects: [project()],
      activityEvents: Array.from({ length: 20 }, (_, index) => ({
        id: `activity_${index}`,
        projectId: "p",
        eventType: "message_saved" as const,
        summary: "event",
        createdAt: timestamp(index),
      })),
    };
    expect(applyProjectBrainRetention(state, {
      maxActivityEvents: 5,
      maxCompletedRuns: 5,
      maxConversations: 5,
      maxMessages: 5,
      maxModelArtifacts: 5,
      maxRunAuditEvents: 5,
    }).activityEvents).toHaveLength(5);
  });

  it("W3-07 SQLite growth is bounded", () => {
    const baseline = readJson(baselinePath);
    const dogfood = fs.existsSync(dogfoodPath) ? readJson(dogfoodPath) : null;
    const baselineSize = Number(baseline.sqliteSizeBytes);
    const lastSample = dogfood?.events?.filter((event: { type: string }) => event.type === "sample").at(-1);
    const currentSize = Number(lastSample?.data?.sqliteSizeBytes ?? baselineSize);
    expect(currentSize).toBeLessThanOrEqual(baselineSize + 5_000_000);
  });

  it("W3-08 incomplete output receives at most one retry", () => {
    const report = validateCodingArtifact({
      taskText: "Create one self-contained index.html game.",
      actions: [{ type: "write_file", path: "index.html", contentPreview: "<!doctype html><html><body><script>" }],
    });
    expect(createBoundedArtifactRetryPlan(report)).toMatchObject({ attemptsAllowed: 1 });
  });

  it("W3-09 partial output is never applied as success", () => {
    const report = validateCodingArtifact({
      taskText: "Create one self-contained index.html game.",
      actions: [{ type: "write_file", path: "index.html", contentPreview: "<!doctype html><html><body><script>" }],
    });
    expect(report.passed).toBe(false);
    expect(report.finalStatus).toBe("validation_failed");
  });

  it("W3-10 model capability routing uses actual capability data", () => {
    expect(deriveOllamaModelCapabilities(model("nomic-embed-text:latest", "nomic-bert", "embed")).chat).toBe("unsupported");
    expect(deriveOllamaModelCapabilities(model("gemma3:4b", "gemma3", "gemma")).chat).toBe("supported");
  });

  it("W3-11 low-memory warning is truthful", () => {
    expect(classifyH1ModelResource({ freeRamBytes: 1_500_000_000, totalRamBytes: 16_000_000_000, modelSizeBytes: 2_000_000_000 })).toBe("low_memory_warning");
  });

  it("W3-12 model-too-large behavior is safe", () => {
    expect(classifyH1ModelResource({ freeRamBytes: 8_000_000_000, totalRamBytes: 16_000_000_000, modelSizeBytes: 15_000_000_000 })).toBe("model_too_large");
  });

  it("W3-13 cancellation remains responsive", () => {
    const comparison = readJson(modelComparisonPath);
    const cancellations = comparison.results.map((result: { tasks: { D: { cancellationLatencyMs: number } } }) => result.tasks.D.cancellationLatencyMs);
    expect(Math.max(...cancellations)).toBeLessThan(5_000);
  });

  it("W3-14 safe shutdown terminalizes active generation", () => {
    const dogfood = readJson(dogfoodPath);
    expect(dogfood.events.some((event: { type: string }) => event.type === "stopped")).toBe(true);
  });

  it("W3-15 installed-model comparison is complete", () => {
    const comparison = readJson(modelComparisonPath);
    expect(comparison.results.map((item: { id: string }) => item.id)).toEqual([
      "qwen2.5-coder:3b",
      "qwen3:4b",
      "gemma3:4b",
      "phi4-mini-reasoning:latest",
      "llama3.2:3b",
    ]);
  });

  it("W3-16 recommended default model is recorded", () => {
    const report = fs.readFileSync(path.join(root, "CODEX_WAVE_03_H1_OPTIMIZATION_CLOSURE_REPORT.md"), "utf8");
    expect(report).toContain("Recommended default model: `qwen2.5-coder:3b`");
  });

  it("W3-17 lower-memory fallback is recorded", () => {
    const report = fs.readFileSync(path.join(root, "CODEX_WAVE_03_H1_OPTIMIZATION_CLOSURE_REPORT.md"), "utf8");
    expect(report).toContain("Lower-memory fallback: `llama3.2:3b`");
  });

  it("W3-18 60-minute dogfood shows bounded growth", () => {
    const dogfood = readJson(dogfoodPath);
    const samples = dogfood.events.filter((event: { type: string }) => event.type === "sample");
    const stopped = dogfood.events.find((event: { type: string }) => event.type === "stopped");
    expect(samples.length).toBeGreaterThanOrEqual(8);
    expect(Number(stopped.data.totalMinutes)).toBeGreaterThanOrEqual(55);
    const workingSets = samples.map((event: { data: { cluex?: { workingSet64?: number } } }) => Number(event.data.cluex?.workingSet64 ?? 0)).filter(Boolean);
    expect(Math.max(...workingSets)).toBeLessThan(500_000_000);
  });

  it("W3-19 Wave 1 regression passes", () => {
    const matrix = readJson(path.join(root, "wave01-pass-b-acceptance-matrix.json"));
    expect(matrix.every((entry: { status: string }) => entry.status === "PASS")).toBe(true);
  });

  it("W3-20 Wave 2 regression passes", () => {
    const matrix = readJson(path.join(root, "wave02-acceptance-matrix.json"));
    expect(matrix.every((entry: { status: string }) => entry.status === "PASS")).toBe(true);
  });
});

function evidencePath(relativePath: string) {
  return path.join(root, "validation-logs", "wave03-h1", relativePath);
}

function readJson(filePath: string) {
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function entries(paths: string[]): KnownProjectFile[] {
  return paths.map((relativePath) => ({
    path: `C:/repo/${relativePath}`,
    isDir: false,
    sizeBytes: 20,
  }));
}

function model(id: string, family: string, digest: string): OllamaModelMetadata {
  return {
    details: { family, parameterSize: "4B", quantizationLevel: "Q4_K_M" },
    digest,
    id,
    name: id,
    sizeBytes: 3_000_000_000,
  };
}

function project() {
  return {
    id: "p",
    name: "p",
    description: "",
    rootPath: "C:/repo",
    status: "planning" as const,
    createdAt: timestamp(0),
    updatedAt: timestamp(0),
  };
}

function timestamp(index: number) {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
}
