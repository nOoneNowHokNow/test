import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function tempDir(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `cluex-task-gate-${label}-`));
}

function writeJson(filePath: string, value: unknown): void {
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
}

function runGate(contractPath: string, matrixPath: string): { ok: boolean; output: string } {
  try {
    return {
      ok: true,
      output: execFileSync(
        process.execPath,
        ["tools/check-task-gate.mjs", path.relative(root, contractPath), path.relative(root, matrixPath)],
        { cwd: root, encoding: "utf8" },
      ),
    };
  } catch (error) {
    return {
      ok: false,
      output:
        error && typeof error === "object" && "stdout" in error
          ? String((error as { stdout: unknown }).stdout)
          : String(error),
    };
  }
}

function writeEvidenceFixture(
  dir: string,
  input: {
    command?: string;
    executionLayer?: string;
    exitCode?: number;
    rawLogName?: string;
    validationCommandId?: string;
  } = {},
) {
  const rawLog = path.join(dir, input.rawLogName ?? "npm-test.stdout.log");
  const stderr = path.join(dir, "stderr.log");
  const metadataFile = path.join(dir, "metadata.json");
  const registryFile = path.join(dir, "validation-command-registry.json");
  const command = input.command ?? "npm test";
  const executionLayer = input.executionLayer ?? "frontend-orchestration";
  const validationCommandId = input.validationCommandId ?? "npm-test";
  fs.writeFileSync(rawLog, "PASS");
  fs.writeFileSync(stderr, "");
  writeJson(metadataFile, {
    validationCommandId,
    command,
    workingDirectory: dir,
    executionLayer,
    startTimestampUtc: "2026-07-02T00:00:00.000Z",
    endTimestampUtc: "2026-07-02T00:00:01.000Z",
    exitCode: input.exitCode ?? 0,
    stdout: path.relative(root, rawLog),
    stderr: path.relative(root, stderr),
  });
  writeJson(registryFile, {
    commands: [
      {
        validationCommandId,
        command,
        workingDirectory: dir,
        executionLayer,
        startTimestampUtc: "2026-07-02T00:00:00.000Z",
        endTimestampUtc: "2026-07-02T00:00:01.000Z",
        exitCode: input.exitCode ?? 0,
        stdoutFile: path.relative(root, rawLog),
        stderrFile: path.relative(root, stderr),
      },
    ],
  });
  return {
    rawLog: path.relative(root, rawLog),
    metadataFile: path.relative(root, metadataFile),
    registryFile: path.relative(root, registryFile),
    validationCommandId,
  };
}

describe("check-task-gate", () => {
  it("rejects a PASS case when the exact test name is not present in the declared file", () => {
    const dir = tempDir("missing-test-name");
    const testFile = path.join(dir, "sample.test.ts");
    const evidenceFile = path.join(dir, "evidence.txt");
    fs.writeFileSync(testFile, "it('real test title', () => {})");
    fs.writeFileSync(evidenceFile, "PASS");
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "unit",
        testFile: path.relative(root, testFile),
        exactTestName: "missing test title",
        validationEvidence: "npm test",
        evidenceFiles: [path.relative(root, evidenceFile)],
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("executable test not found");
  });

  it("rejects a PASS case when a declared raw evidence file is empty", () => {
    const dir = tempDir("empty-evidence");
    const testFile = path.join(dir, "sample.test.ts");
    const evidenceFile = path.join(dir, "evidence.txt");
    fs.writeFileSync(testFile, "it('real test title', () => {})");
    fs.writeFileSync(evidenceFile, "");
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "unit",
        testFile: path.relative(root, testFile),
        exactTestName: "real test title",
        validationEvidence: "npm test",
        evidenceFiles: [path.relative(root, evidenceFile)],
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("evidence file missing or empty");
  });

  it("rejects PASS notes that contradict completed validation", () => {
    const dir = tempDir("contradictory-notes");
    const testFile = path.join(dir, "sample.test.ts");
    const evidenceFile = path.join(dir, "evidence.txt");
    fs.writeFileSync(testFile, "it('real test title', () => {})");
    fs.writeFileSync(evidenceFile, "PASS");
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "unit",
        testFile: path.relative(root, testFile),
        exactTestName: "real test title",
        validationEvidence: "npm test",
        evidenceFiles: [path.relative(root, evidenceFile)],
        notes: "PASS is assumed from source inspection only.",
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("notes contradict PASS");
  });

  it("rejects source symbols, describe titles, and comments used as exact test names", () => {
    const dir = tempDir("source-symbols");
    const testFile = path.join(dir, "sample.test.ts");
    const evidenceFile = path.join(dir, "evidence.txt");
    fs.writeFileSync(
      testFile,
      [
        "describe('describe title only', () => {",
        "  // comment title only",
        "  const source_symbol = true;",
        "  it('real executable title', () => {});",
        "});",
      ].join("\n"),
    );
    fs.writeFileSync(evidenceFile, "PASS");
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      acceptanceCriteria: [{ caseId: "X01" }, { caseId: "X02" }, { caseId: "X03" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, ["source_symbol", "describe title only", "comment title only"].map((name, index) => ({
      caseId: `X0${index + 1}`,
      status: "PASS",
      minimumExecutionLayer: "unit",
      testFile: path.relative(root, testFile),
      exactTestName: name,
      validationEvidence: "npm test",
      rawEvidenceFile: path.relative(root, evidenceFile),
    })));

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("executable test not found");
  });

  it("rejects Rust function names without a test attribute", () => {
    const dir = tempDir("rust-no-attribute");
    const testFile = path.join(dir, "sample.rs");
    const evidenceFile = path.join(dir, "evidence.txt");
    fs.writeFileSync(testFile, "fn plain_function_name() {}\n#[test]\nfn real_rust_test() {}");
    fs.writeFileSync(evidenceFile, "PASS");
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["cargo test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "native",
        testFile: path.relative(root, testFile),
        exactTestName: "plain_function_name",
        validationEvidence: "cargo test",
        rawEvidenceFile: path.relative(root, evidenceFile),
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("executable test not found");
  });

  it("accepts a Rust test function only when it has a test attribute", () => {
    const dir = tempDir("rust-attribute");
    const testFile = path.join(dir, "sample.rs");
    const evidenceFile = path.join(dir, "evidence.txt");
    fs.writeFileSync(testFile, "#[test]\nfn real_rust_test() {}");
    fs.writeFileSync(evidenceFile, "PASS");
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["cargo test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "native",
        testFile: path.relative(root, testFile),
        exactTestName: "real_rust_test",
        validationEvidence: "cargo test",
        rawEvidenceFile: path.relative(root, evidenceFile),
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(true);
  });

  it("rejects non-zero validation exit codes", () => {
    const dir = tempDir("nonzero-exit");
    const testFile = path.join(dir, "sample.test.ts");
    const evidenceFile = path.join(dir, "evidence.txt");
    fs.writeFileSync(testFile, "it('real test title', () => {})");
    fs.writeFileSync(evidenceFile, "exitCode: 1");
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "unit",
        testFile: path.relative(root, testFile),
        exactTestName: "real test title",
        validationEvidence: "npm test",
        rawEvidenceFile: path.relative(root, evidenceFile),
        validationExitCode: 1,
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("validation exit code is not zero");
  });

  it("rejects canonical C-case semantic mismatches", () => {
    const dir = tempDir("semantic-mismatch");
    const testFile = path.join(dir, "sample.test.ts");
    const evidenceFile = path.join(dir, "evidence.txt");
    const registryFile = path.join(dir, "registry.json");
    fs.writeFileSync(testFile, "it('manual production test', () => {})");
    fs.writeFileSync(evidenceFile, "PASS");
    writeJson(registryFile, {
      cases: {
        C29: {
          key: "manual_command_entry",
          description: "manual command production entry",
        },
      },
    });
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      caseRegistryPath: path.relative(root, registryFile),
      acceptanceCriteria: [{ caseId: "C29" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "C29",
        requirementKey: "automatic_validation_entry",
        status: "PASS",
        minimumExecutionLayer: "frontend",
        testFile: path.relative(root, testFile),
        exactTestName: "manual production test",
        validationEvidence: "npm test",
        rawEvidenceFile: path.relative(root, evidenceFile),
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("requirementKey does not match canonical registry");
  });

  it("rejects a Rust case mapped to npm evidence", () => {
    const dir = tempDir("rust-npm-evidence");
    const testFile = path.join(dir, "sample.rs");
    fs.writeFileSync(testFile, "#[test]\nfn native_test() {}");
    const evidence = writeEvidenceFixture(dir, {
      command: "npm test",
      executionLayer: "rust-unit",
      rawLogName: "npm-test.stdout.log",
      validationCommandId: "npm-test",
    });
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      validationCommandRegistryPath: evidence.registryFile,
      requiresEvidenceRegistry: true,
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "rust-unit",
        testFile: path.relative(root, testFile),
        exactTestName: "native_test",
        validationEvidence: "npm test",
        rawEvidenceFile: evidence.rawLog,
        metadataFile: evidence.metadataFile,
        validationCommandId: evidence.validationCommandId,
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("Rust/native case must reference cargo-test evidence");
  });

  it("rejects a frontend case mapped to cargo evidence", () => {
    const dir = tempDir("frontend-cargo-evidence");
    const testFile = path.join(dir, "sample.test.ts");
    fs.writeFileSync(testFile, "it('frontend test', () => {})");
    const evidence = writeEvidenceFixture(dir, {
      command: "cargo test --manifest-path src-tauri/Cargo.toml",
      executionLayer: "frontend-orchestration",
      rawLogName: "cargo-test.stdout.log",
      validationCommandId: "cargo-test",
    });
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      validationCommandRegistryPath: evidence.registryFile,
      requiresEvidenceRegistry: true,
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["cargo test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "frontend-orchestration",
        testFile: path.relative(root, testFile),
        exactTestName: "frontend test",
        validationEvidence: "cargo test",
        rawEvidenceFile: evidence.rawLog,
        metadataFile: evidence.metadataFile,
        validationCommandId: evidence.validationCommandId,
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("frontend case must not reference cargo-test evidence");
  });

  it("rejects metadata command mismatches and non-zero metadata exit codes", () => {
    const dir = tempDir("metadata-mismatch");
    const testFile = path.join(dir, "sample.test.ts");
    fs.writeFileSync(testFile, "it('frontend test', () => {})");
    const evidence = writeEvidenceFixture(dir);
    const metadataPath = path.join(root, evidence.metadataFile);
    const metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8"));
    writeJson(metadataPath, { ...metadata, command: "npm run different", exitCode: 1 });
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      validationCommandRegistryPath: evidence.registryFile,
      requiresEvidenceRegistry: true,
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "frontend-orchestration",
        testFile: path.relative(root, testFile),
        exactTestName: "frontend test",
        validationEvidence: "npm test",
        rawEvidenceFile: evidence.rawLog,
        metadataFile: evidence.metadataFile,
        validationCommandId: evidence.validationCommandId,
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("metadata command does not match registry");
    expect(result.output).toContain("metadata exitCode is not zero");
  });

  it("rejects missing clean-extraction evidence and shared source/clean evidence paths", () => {
    const dir = tempDir("clean-evidence");
    const testFile = path.join(dir, "sample.test.ts");
    fs.writeFileSync(testFile, "it('frontend test', () => {})");
    const evidence = writeEvidenceFixture(dir);
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      validationCommandRegistryPath: evidence.registryFile,
      requiresEvidenceRegistry: true,
      requiresSourceTreeLogs: true,
      requiredSourceTreeLogs: [evidence.rawLog],
      requiresCleanExtractionLogs: true,
      requiredCleanExtractionLogs: [evidence.rawLog],
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "frontend-orchestration",
        testFile: path.relative(root, testFile),
        exactTestName: "frontend test",
        validationEvidence: "npm test",
        rawEvidenceFile: evidence.rawLog,
        metadataFile: evidence.metadataFile,
        validationCommandId: evidence.validationCommandId,
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("source-tree and clean-extraction evidence must not point to the same file");
  });

  it("rejects missing source-tree evidence when source-tree logs are required", () => {
    const dir = tempDir("source-evidence");
    const testFile = path.join(dir, "sample.test.ts");
    fs.writeFileSync(testFile, "it('frontend test', () => {})");
    const evidence = writeEvidenceFixture(dir);
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      validationCommandRegistryPath: evidence.registryFile,
      requiresEvidenceRegistry: true,
      requiresSourceTreeLogs: true,
      requiredSourceTreeLogs: [],
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "frontend-orchestration",
        testFile: path.relative(root, testFile),
        exactTestName: "frontend test",
        validationEvidence: "npm test",
        rawEvidenceFile: evidence.rawLog,
        metadataFile: evidence.metadataFile,
        validationCommandId: evidence.validationCommandId,
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("requiresSourceTreeLogs is true but requiredSourceTreeLogs is empty");
  });

  it("rejects missing raw logs and metadata files in the evidence object", () => {
    const dir = tempDir("missing-metadata");
    const testFile = path.join(dir, "sample.test.ts");
    fs.writeFileSync(testFile, "it('frontend test', () => {})");
    const evidence = writeEvidenceFixture(dir);
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      validationCommandRegistryPath: evidence.registryFile,
      requiresEvidenceRegistry: true,
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "frontend-orchestration",
        testFile: path.relative(root, testFile),
        exactTestName: "frontend test",
        validationEvidence: "npm test",
        rawEvidenceFile: path.relative(root, path.join(dir, "missing.log")),
        metadataFile: path.relative(root, path.join(dir, "missing.json")),
        validationCommandId: evidence.validationCommandId,
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("evidence file missing or empty");
    expect(result.output).toContain("metadata file missing");
  });

  it("rejects evidence timestamps before the declared package run", () => {
    const dir = tempDir("stale-evidence");
    const testFile = path.join(dir, "sample.test.ts");
    fs.writeFileSync(testFile, "it('frontend test', () => {})");
    const evidence = writeEvidenceFixture(dir);
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      validationCommandRegistryPath: evidence.registryFile,
      requiresEvidenceRegistry: true,
      evidenceNotBefore: "2026-07-03T00:00:00.000Z",
      acceptanceCriteria: [{ caseId: "X01" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "X01",
        status: "PASS",
        minimumExecutionLayer: "frontend-orchestration",
        testFile: path.relative(root, testFile),
        exactTestName: "frontend test",
        validationEvidence: "npm test",
        rawEvidenceFile: evidence.rawLog,
        metadataFile: evidence.metadataFile,
        validationCommandId: evidence.validationCommandId,
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("evidence timestamp predates the current package run");
  });

  it("rejects canonical title and production path mismatches", () => {
    const dir = tempDir("canonical-title");
    const testFile = path.join(dir, "sample.test.ts");
    fs.writeFileSync(testFile, "it('manual production test', () => {})");
    const evidenceFile = path.join(dir, "evidence.txt");
    const registryFile = path.join(dir, "registry.json");
    fs.writeFileSync(evidenceFile, "PASS");
    writeJson(registryFile, {
      cases: {
        C29: {
          key: "manual_command_entry",
          canonicalTitle: "manual command production entry",
          productionPathType: "manual-command",
          executionLayer: "frontend-orchestration",
        },
      },
    });
    const contractPath = path.join(dir, "contract.json");
    const matrixPath = path.join(dir, "matrix.json");
    writeJson(contractPath, {
      caseRegistryPath: path.relative(root, registryFile),
      acceptanceCriteria: [{ caseId: "C29" }],
      validationCommands: ["npm test"],
    });
    writeJson(matrixPath, [
      {
        caseId: "C29",
        requirementKey: "manual_command_entry",
        canonicalTitle: "automatic validation command production entry",
        productionPathType: "automatic-validation-command",
        status: "PASS",
        minimumExecutionLayer: "frontend-orchestration",
        testFile: path.relative(root, testFile),
        exactTestName: "manual production test",
        validationEvidence: "npm test",
        rawEvidenceFile: path.relative(root, evidenceFile),
      },
    ]);

    const result = runGate(contractPath, matrixPath);

    expect(result.ok).toBe(false);
    expect(result.output).toContain("canonicalTitle does not match canonical registry");
    expect(result.output).toContain("productionPathType does not match canonical registry");
  });
});
