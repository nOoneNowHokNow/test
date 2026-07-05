import fs from "fs";
import path from "path";

const [contractPath, matrixPath] = process.argv.slice(2);
const root = process.cwd();
const errors = [];
const forbiddenPassNotes = [
  "source inspection only",
  "future target",
  "stronger proof remains",
  "indirectly covered",
  "not executed end to end",
  "assumed",
  "mock-only wiring",
];

function fail(message) {
  errors.push(message);
}

function readJson(filePath, label) {
  if (!filePath) {
    fail(`${label} path is required`);
    return null;
  }
  const resolved = path.resolve(root, filePath);
  if (!fs.existsSync(resolved)) {
    fail(`${label} file missing: ${filePath}`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(resolved, "utf8").replace(/^\uFEFF/, "").replace(/^๏ปฟ/, ""));
  } catch (error) {
    fail(`${label} JSON is invalid: ${error.message}`);
    return null;
  }
}

function splitList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  return String(value || "")
    .split(";")
    .map((item) => item.trim())
    .filter(Boolean);
}

function fileExistsAndNonEmpty(filePath) {
  const resolved = path.resolve(root, filePath);
  return fs.existsSync(resolved) && fs.statSync(resolved).isFile() && fs.statSync(resolved).size > 0;
}

function readTextFile(filePath) {
  return fs.readFileSync(path.resolve(root, filePath), "utf8");
}

function normalizePathForCompare(value) {
  return String(value || "").replace(/\\/g, "/");
}

function pathsReferToSameFile(left, right) {
  const normalizedLeft = normalizePathForCompare(left);
  const normalizedRight = normalizePathForCompare(right);
  return (
    normalizedLeft === normalizedRight ||
    normalizedLeft.endsWith(`/${normalizedRight}`) ||
    normalizedRight.endsWith(`/${normalizedLeft}`)
  );
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasExecutableTestTitle(filePath, text, testName) {
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(filePath) || /\.[cm]?[jt]sx?$/.test(filePath)) {
    const escaped = escapeRegExp(testName);
    const jsTestPattern = new RegExp(`\\b(?:it|test)\\(\\s*(['"\`])${escaped}\\1\\s*,`, "m");
    return jsTestPattern.test(text);
  }
  if (/\.rs$/.test(filePath)) {
    const escaped = escapeRegExp(testName);
    const rustTestPattern = new RegExp(
      `#\\s*\\[\\s*(?:(?:tokio::)?test)\\s*\\][\\s\\r\\n]*(?:async\\s+)?fn\\s+${escaped}\\s*\\(`,
      "m",
    );
    return rustTestPattern.test(text);
  }
  return false;
}

const contract = readJson(contractPath, "task contract");
const matrix = readJson(matrixPath, "acceptance matrix");
const registryPath = contract?.caseRegistryPath ?? "tools/pass-a-case-registry.json";
const caseRegistry = fs.existsSync(path.resolve(root, registryPath))
  ? readJson(registryPath, "case registry")
  : null;
const commandRegistryPath = contract?.validationCommandRegistryPath;
const commandRegistry = commandRegistryPath ? readJson(commandRegistryPath, "validation command registry") : null;
const commandRegistryEntries = Array.isArray(commandRegistry?.commands)
  ? commandRegistry.commands
  : Array.isArray(commandRegistry)
    ? commandRegistry
    : [];
const commandsById = new Map(commandRegistryEntries.map((entry) => [entry.validationCommandId, entry]));

const criteria = Array.isArray(contract?.acceptanceCriteria) ? contract.acceptanceCriteria : [];
const entries = Array.isArray(matrix) ? matrix : Array.isArray(matrix?.cases) ? matrix.cases : [];
const entriesById = new Map(entries.map((entry) => [entry.caseId, entry]));

if (criteria.length === 0) fail("task contract acceptanceCriteria is empty or missing");
if (entries.length === 0) fail("acceptance matrix has no entries");

for (const criterion of criteria) {
  const caseId = typeof criterion === "string" ? criterion : criterion?.caseId;
  if (!caseId) {
    fail("acceptance criterion missing caseId");
    continue;
  }
  if (!entriesById.has(caseId)) fail(`required case is missing: ${caseId}`);
}

for (const entry of entries) {
  if (!entry.caseId) fail("matrix entry missing caseId");
  if (entry.status !== "PASS") fail(`${entry.caseId || "<unknown>"} status is not PASS`);
  const evidence = entry.evidence ?? {};
  const minimumExecutionLayer = entry.minimumExecutionLayer ?? evidence.executionLayer ?? entry.executionLayer;
  const exactTestName = entry.exactTestName ?? entry.testName;
  if (!minimumExecutionLayer) fail(`${entry.caseId || "<unknown>"} minimumExecutionLayer is missing`);
  if (!entry.testFile) fail(`${entry.caseId || "<unknown>"} testFile is missing`);
  if (!exactTestName) fail(`${entry.caseId || "<unknown>"} exactTestName is missing`);
  if (!entry.validationEvidence) fail(`${entry.caseId || "<unknown>"} required validation evidence is missing`);

  const testFiles = splitList(entry.testFile);
  const exactTestNames = splitList(exactTestName);
  const testFileTexts = new Map();
  for (const testFile of testFiles) {
    const resolved = path.resolve(root, testFile);
    if (!fs.existsSync(resolved)) {
      fail(`${entry.caseId} test file does not exist: ${testFile}`);
      continue;
    }
    testFileTexts.set(testFile, fs.readFileSync(resolved, "utf8"));
  }
  for (const testName of exactTestNames) {
    const found = [...testFileTexts.entries()].some(([testFile, text]) =>
      hasExecutableTestTitle(testFile, text, testName),
    );
    if (testFileTexts.size > 0 && !found) {
      fail(`${entry.caseId} executable test not found in declared test files: ${testName}`);
    }
  }

  const evidenceFiles = splitList(evidence.rawEvidenceFile ?? entry.rawEvidenceFile ?? entry.evidenceFiles ?? entry.rawEvidenceFiles);
  if (evidenceFiles.length === 0) fail(`${entry.caseId || "<unknown>"} rawEvidenceFile is missing`);
  for (const evidenceFile of evidenceFiles) {
    if (!fileExistsAndNonEmpty(evidenceFile)) {
      fail(`${entry.caseId} evidence file missing or empty: ${evidenceFile}`);
    }
  }
  if (entry.validationExitCode !== undefined && Number(entry.validationExitCode) !== 0) {
    fail(`${entry.caseId} validation exit code is not zero: ${entry.validationExitCode}`);
  }
  if (entry.commandExitCode !== undefined && Number(entry.commandExitCode) !== 0) {
    fail(`${entry.caseId} command exit code is not zero: ${entry.commandExitCode}`);
  }

  const validationCommandId = evidence.validationCommandId ?? entry.validationCommandId;
  const metadataFile = evidence.metadataFile ?? entry.metadataFile;
  if (contract?.requiresEvidenceRegistry || commandRegistryPath || entry.evidence) {
    if (!validationCommandId) fail(`${entry.caseId || "<unknown>"} validationCommandId is missing`);
    if (!metadataFile) fail(`${entry.caseId || "<unknown>"} metadataFile is missing`);
    if (!evidenceFiles[0]) fail(`${entry.caseId || "<unknown>"} rawEvidenceFile is missing`);
    const command = validationCommandId ? commandsById.get(validationCommandId) : undefined;
    if (validationCommandId && !command) fail(`${entry.caseId} validationCommandId not found in registry: ${validationCommandId}`);
    const metadata = metadataFile ? readJson(metadataFile, `${entry.caseId} metadata`) : null;
    if (metadataFile && !fileExistsAndNonEmpty(metadataFile)) fail(`${entry.caseId} metadata file missing or empty: ${metadataFile}`);
    if (metadata) {
      if (Number(metadata.exitCode) !== 0) fail(`${entry.caseId} metadata exitCode is not zero: ${metadata.exitCode}`);
      if (command) {
        if (metadata.command !== command.command) {
          fail(`${entry.caseId} metadata command does not match registry: ${metadata.command} !== ${command.command}`);
        }
        if (command.executionLayer && command.executionLayer !== "multi" && minimumExecutionLayer !== command.executionLayer) {
          fail(`${entry.caseId} execution layer does not match registry: ${minimumExecutionLayer} !== ${command.executionLayer}`);
        }
        if (metadata.stdout && command.stdoutFile && !pathsReferToSameFile(metadata.stdout, command.stdoutFile)) {
          fail(`${entry.caseId} metadata stdout does not match registry`);
        }
        if (metadata.stderr && command.stderrFile && !pathsReferToSameFile(metadata.stderr, command.stderrFile)) {
          fail(`${entry.caseId} metadata stderr does not match registry`);
        }
      }
      if (evidenceFiles[0] && metadata.stdout && !pathsReferToSameFile(metadata.stdout, evidenceFiles[0])) {
        fail(`${entry.caseId} raw evidence file does not match metadata stdout`);
      }
      if (contract?.evidenceNotBefore && metadata.endTimestampUtc) {
        const metadataEnd = Date.parse(metadata.endTimestampUtc);
        const notBefore = Date.parse(contract.evidenceNotBefore);
        if (Number.isFinite(metadataEnd) && Number.isFinite(notBefore) && metadataEnd < notBefore) {
          fail(`${entry.caseId} evidence timestamp predates the current package run`);
        }
      }
    }

    const layerText = String(minimumExecutionLayer);
    const rawEvidenceText = normalizePathForCompare(evidenceFiles.join(";"));
    const declaredFiles = splitList(entry.testFile);
    const declaresRust = declaredFiles.some((file) => file.endsWith(".rs")) || /rust/.test(layerText);
    const declaresFrontend = declaredFiles.some((file) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(file)) || /frontend|repository|node/.test(layerText);
    if (declaresRust && !/cargo-test/.test(rawEvidenceText)) {
      fail(`${entry.caseId} Rust/native case must reference cargo-test evidence`);
    }
    if (declaresFrontend && /cargo-test/.test(rawEvidenceText) && !/rust/.test(layerText)) {
      fail(`${entry.caseId} frontend case must not reference cargo-test evidence`);
    }
  }

  const registryEntry = caseRegistry?.cases?.[entry.caseId];
  if (registryEntry) {
    if (!entry.requirementKey) fail(`${entry.caseId} requirementKey is missing`);
    if (entry.requirementKey && entry.requirementKey !== registryEntry.key) {
      fail(`${entry.caseId} requirementKey does not match canonical registry: ${entry.requirementKey} !== ${registryEntry.key}`);
    }
    if (entry.canonicalTitle && registryEntry.canonicalTitle && entry.canonicalTitle !== registryEntry.canonicalTitle) {
      fail(`${entry.caseId} canonicalTitle does not match canonical registry: ${entry.canonicalTitle} !== ${registryEntry.canonicalTitle}`);
    }
    if (
      entry.productionPathType &&
      registryEntry.productionPathType &&
      entry.productionPathType !== registryEntry.productionPathType
    ) {
      fail(
        `${entry.caseId} productionPathType does not match canonical registry: ${entry.productionPathType} !== ${registryEntry.productionPathType}`,
      );
    }
    if (entry.canonicalTitle === undefined && registryEntry.canonicalTitle) {
      fail(`${entry.caseId} canonicalTitle is missing`);
    }
    if (entry.productionPathType === undefined && registryEntry.productionPathType) {
      fail(`${entry.caseId} productionPathType is missing`);
    }
    if (registryEntry.executionLayer && minimumExecutionLayer !== registryEntry.executionLayer) {
      fail(`${entry.caseId} evidence execution layer is incompatible with canonical registry`);
    }
  }

  const notes = String(entry.notes || "").toLowerCase();
  for (const phrase of forbiddenPassNotes) {
    if (notes.includes(phrase)) fail(`${entry.caseId} notes contradict PASS: ${phrase}`);
  }
}

const validationCommands = Array.isArray(contract?.validationCommands) ? contract.validationCommands : [];
if (validationCommands.length === 0) fail("task contract validationCommands is empty or missing");

if (contract?.requiresSourceTreeLogs && splitList(contract?.requiredSourceTreeLogs).length === 0) {
  fail("requiresSourceTreeLogs is true but requiredSourceTreeLogs is empty");
}

for (const logFile of splitList(contract?.requiredSourceTreeLogs)) {
  if (!fileExistsAndNonEmpty(logFile)) fail(`required source-tree log missing or empty: ${logFile}`);
}

if (contract?.requiresCleanExtractionLogs) {
  const cleanLogs = splitList(contract?.requiredCleanExtractionLogs);
  if (cleanLogs.length === 0) fail("requiresCleanExtractionLogs is true but requiredCleanExtractionLogs is empty");
  for (const logFile of splitList(contract?.requiredCleanExtractionLogs)) {
    if (!fileExistsAndNonEmpty(logFile)) fail(`required clean-extraction log missing or empty: ${logFile}`);
  }
}

for (const sourceLog of splitList(contract?.requiredSourceTreeLogs)) {
  for (const cleanLog of splitList(contract?.requiredCleanExtractionLogs)) {
    if (pathsReferToSameFile(sourceLog, cleanLog)) {
      fail("source-tree and clean-extraction evidence must not point to the same file");
    }
  }
}

for (const caseId of splitList(contract?.affectedMainCaseIds)) {
  if (!entriesById.has(caseId)) fail(`affected main case is missing from matrix: ${caseId}`);
}

const result = {
  verdict: errors.length === 0 ? "PASS" : "FAIL",
  checkedAt: new Date().toISOString(),
  contractPath,
  matrixPath,
  requiredCases: criteria.length,
  matrixCases: entries.length,
  errors,
};

console.log(JSON.stringify(result, null, 2));
if (errors.length > 0) process.exit(1);
