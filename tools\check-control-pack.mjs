import fs from "fs";
import path from "path";

const root = process.cwd();
const args = process.argv.slice(2);
const outputDirArgIndex = args.indexOf("--output-dir");
const outputDir =
  outputDirArgIndex >= 0 && args[outputDirArgIndex + 1]
    ? path.resolve(root, args[outputDirArgIndex + 1])
    : root;

const errors = [];
const warnings = [];
const checkedFiles = [];
const registerPath = "docs/control-document-register.json";
const obsoleteMarkers = [
  "10F94DEF02537B00909452131CB3E7D29303DA4CD917955068B4EE689AB75291",
  "1450B7D",
  "FFF631",
  "6A4C5AFB",
];
const requiredNegativeCases = [
  "task03-current-wave",
  "second-active-brief",
  "alter-next-baseline-hash",
  "remove-registered-active-file",
];

function abs(rel) {
  return path.join(root, rel);
}

function exists(rel) {
  return fs.existsSync(abs(rel));
}

function readText(rel) {
  checkedFiles.push(rel);
  const bytes = fs.readFileSync(abs(rel));
  const text = bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString("utf16le") : bytes.toString("utf8");
  return text.replace(/^\uFEFF/, "");
}

function readJson(rel) {
  return JSON.parse(readText(rel));
}

function addError(message) {
  errors.push(message);
}

function listMarkdown(dir) {
  const full = abs(dir);
  if (!fs.existsSync(full)) return [];
  return fs
    .readdirSync(full)
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.join(dir, name).replace(/\\/g, "/"));
}

function resolveMarkdownLink(fromRel, href) {
  if (/^(https?:|mailto:|#)/i.test(href)) return null;
  const clean = href.split("#")[0];
  if (!clean) return null;
  return path
    .normalize(path.join(path.dirname(abs(fromRel)), decodeURIComponent(clean)))
    .replace(/\\/g, "/");
}

let register = null;
if (!exists(registerPath)) {
  addError(`required file missing: ${registerPath}`);
} else {
  try {
    register = readJson(registerPath);
  } catch (error) {
    addError(`control-document-register.json is invalid JSON: ${error.message}`);
  }
}

const currentWave = register?.currentWave;
const activeTaskBrief = register?.activeTaskBrief;
const acceptedBaselineHash = register?.currentArtifactHash || register?.currentBaselineHash || null;
const documents = Array.isArray(register?.documents) ? register.documents : [];
const activeDocsFromRegister = documents
  .filter((doc) => ["active-authority", "active-reference"].includes(doc.status))
  .map((doc) => doc.path);

const requiredFiles = [
  "AGENTS.md",
  "README.md",
  "NEXT_CODEX_PROMPT.md",
  "docs/00-start-here.md",
  "docs/11-roadmap.md",
  "docs/13-codex-operating-manual.md",
  "docs/18-codex-control-plane.md",
  "docs/19-validation-evidence-policy.md",
  "docs/20-codex-execution-contract.md",
  "PROJECT_OVERVIEW.md",
  "ROADMAP.md",
  "Cluex-Codex-Execution-Contract-v1.txt",
  "Cluex-Project-Overview-v2.txt",
  "Cluex-Roadmap-v2.txt",
  registerPath,
  "tasks/README.md",
  activeTaskBrief,
  "tasks/planned/wave-02-runtime-multimodel.md",
  "tasks/planned/wave-03-offline-model-performance.md",
  "tasks/planned/wave-04-ux-diagnostics-git.md",
  "tasks/planned/wave-05-windows-alpha-release.md",
  "tasks/archive/README.md",
  "prompts/00-master-codex-prompt.md",
  "prompts/README.md",
  "tools/check-control-pack.mjs",
].filter(Boolean);

for (const file of requiredFiles) {
  if (!exists(file)) addError(`required file missing: ${file}`);
}

if (!currentWave) addError("register currentWave is missing");
if (!activeTaskBrief) addError("register activeTaskBrief is missing");
if (!acceptedBaselineHash) addError("register currentBaselineHash/currentArtifactHash is missing");
if (acceptedBaselineHash && !/^[A-F0-9]{64}$/.test(acceptedBaselineHash)) {
  addError(`accepted baseline hash is not a SHA256: ${acceptedBaselineHash}`);
}

const activeBriefs = listMarkdown("tasks/active");
if (activeBriefs.length !== 1) {
  addError(`expected exactly one active wave brief, found ${activeBriefs.length}: ${activeBriefs.join(", ")}`);
}
if (activeTaskBrief && activeBriefs.length === 1 && activeBriefs[0] !== activeTaskBrief) {
  addError(`active brief ${activeBriefs[0]} disagrees with register activeTaskBrief ${activeTaskBrief}`);
}

for (const doc of documents) {
  if (!exists(doc.path)) addError(`register references missing file: ${doc.path}`);
  if (doc.status === "active-authority" && doc.path.includes("tasks/archive/")) {
    addError(`archived file cannot be active authority: ${doc.path}`);
  }
}

const activeDocs = [
  ...new Set([
    "AGENTS.md",
    "README.md",
    "NEXT_CODEX_PROMPT.md",
    "docs/00-start-here.md",
    "docs/11-roadmap.md",
    "docs/13-codex-operating-manual.md",
    "docs/18-codex-control-plane.md",
    "docs/19-validation-evidence-policy.md",
    "docs/20-codex-execution-contract.md",
    "PROJECT_OVERVIEW.md",
    "ROADMAP.md",
    "tasks/README.md",
    activeTaskBrief,
    "prompts/00-master-codex-prompt.md",
    "prompts/README.md",
    ...activeDocsFromRegister,
  ].filter(Boolean)),
].filter(exists);

for (const rel of activeDocs) {
  const text = readText(rel);
  for (const marker of obsoleteMarkers) {
    if (text.includes(marker)) addError(`${rel} contains obsolete current marker: ${marker}`);
  }
  if (/Task\s*03/i.test(text)) addError(`${rel} names Task 03 in an active document`);
  if (/Phase\s*(00|01|02|32)\b/i.test(text)) addError(`${rel} contains obsolete phase marker`);
  if (/tasks\/phase-|tasks\\phase-/i.test(text)) addError(`${rel} references legacy phase task path`);
  if (/tasks\/archive\/legacy-phases|tasks\\archive\\legacy-phases/i.test(text) && /active authority|next task|current delivery|execute/i.test(text)) {
    addError(`${rel} points to legacy archive as active authority`);
  }
  const hashes = text.match(/[A-F0-9]{64}/g) || [];
  for (const value of hashes) {
    if (acceptedBaselineHash && value !== acceptedBaselineHash) {
      addError(`${rel} contains a current-looking hash that is not the accepted baseline: ${value}`);
    }
  }
  const links = [...text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)].map((match) => match[1]);
  for (const href of links) {
    const target = resolveMarkdownLink(rel, href);
    if (target && !fs.existsSync(target)) addError(`${rel} has broken Markdown link: ${href}`);
  }
}

if (exists("NEXT_CODEX_PROMPT.md")) {
  const next = readText("NEXT_CODEX_PROMPT.md");
  if ((next.match(/Current Baseline/gi) || []).length !== 1) addError("NEXT_CODEX_PROMPT.md must contain exactly one Current Baseline section");
  if ((next.match(/Next Approved Delivery Unit/gi) || []).length !== 1) addError("NEXT_CODEX_PROMPT.md must contain exactly one Next Approved Delivery Unit section");
  if (/\b(Begin|Start|Execute|Implement)\s+Wave\s+1\b/i.test(next) && !/Do not begin Wave 1 automatically/i.test(next)) {
    addError("NEXT_CODEX_PROMPT.md attempts to auto-start Wave 1");
  }
  if (acceptedBaselineHash && !next.includes(acceptedBaselineHash)) addError("NEXT_CODEX_PROMPT.md missing accepted baseline hash");
}

for (const rel of ["AGENTS.md", "docs/18-codex-control-plane.md", "docs/11-roadmap.md", "NEXT_CODEX_PROMPT.md", activeTaskBrief].filter(Boolean)) {
  if (!exists(rel)) continue;
  const text = readText(rel);
  if (acceptedBaselineHash && !text.includes(acceptedBaselineHash)) addError(`${rel} missing accepted baseline hash`);
  if (!/Wave\s+1\s+-\s+Project Intelligence \+ Safe Execution/i.test(text)) addError(`${rel} missing active Wave 1 declaration`);
}

if (exists("docs/18-codex-control-plane.md")) {
  const text = readText("docs/18-codex-control-plane.md");
  if (!text.includes("Wave 0 - Reliability Foundation: CLOSED")) addError("control plane missing Wave 0 closed declaration");
  if (!text.includes("Task 01 - Action Reliability: CLOSED")) addError("control plane missing Task 01 closed declaration");
  if (!text.includes("Task 02 - Integrated Workflow and Durable State: CLOSED")) addError("control plane missing Task 02 closed declaration");
}

const exactAuthoritativeCopies = [
  ["Cluex-Codex-Execution-Contract-v1.txt", "docs/20-codex-execution-contract.md"],
  ["Cluex-Project-Overview-v2.txt", "PROJECT_OVERVIEW.md"],
  ["Cluex-Roadmap-v2.txt", "ROADMAP.md"],
];
for (const [source, target] of exactAuthoritativeCopies) {
  if (!exists(source) || !exists(target)) continue;
  const sourceBytes = fs.readFileSync(abs(source));
  const targetBytes = fs.readFileSync(abs(target));
  if (!sourceBytes.equals(targetBytes)) addError(`${target} is not an exact byte-for-byte copy of ${source}`);
}

const requiredPolicyStatements = [
  ["docs/20-codex-execution-contract.md", [
    "## 1. Purpose",
    "## 2. Vertical Slice Rule",
    "## 3. Horizontal Work",
    "## 4. Task Contract",
    "## 5. Definition of PASS",
    "## 6. Evidence Levels",
    "## 7. Machine-Readable Gate",
    "## 8. Production Authority",
    "## 9. Validation Process",
    "## 10. Independent Review",
    "## 11. Stop Conditions",
    "## 12. Closure Rule",
  ]],
  ["PROJECT_OVERVIEW.md", [
    "Cluex is a local-first desktop AI coding agent.",
    "SQLite-authoritative",
    "The model is not the authority",
    "Ollama on Windows",
    "one active model at a time",
    "Internal Alpha",
  ]],
  ["ROADMAP.md", [
    "Ollama for Windows",
    "LM Studio certification",
    "single-model baseline is measured",
    "Wave 3",
    "H1",
    "llama.cpp sidecar",
  ]],
];
for (const [rel, snippets] of requiredPolicyStatements) {
  if (!exists(rel)) continue;
  const text = readText(rel);
  for (const snippet of snippets) {
    if (!text.includes(snippet)) addError(`${rel} missing required policy statement: ${snippet}`);
  }
}

const authorityByPath = new Map(documents.map((doc) => [doc.path, doc]));
for (const legacyPath of ["docs/11-roadmap.md"]) {
  const legacy = authorityByPath.get(legacyPath);
  const roadmap = authorityByPath.get("ROADMAP.md");
  if (legacy && roadmap && legacy.status === "active-authority" && legacy.authority <= roadmap.authority) {
    addError(`${legacyPath} has conflicting active authority equal to or higher than ROADMAP.md`);
  }
}

function readOptionalJson(rel) {
  const file = abs(rel);
  if (!fs.existsSync(file)) return null;
  const bytes = fs.readFileSync(file);
  const text = bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString("utf16le") : bytes.toString("utf8");
  return JSON.parse(text.replace(/^\uFEFF/, ""));
}

const negativeTests = readOptionalJson("control-pack-negative-tests.json") || [];
if (negativeTests.length > 0) {
  const byName = new Map(negativeTests.map((test) => [test.name, test]));
  for (const name of requiredNegativeCases) {
    if (!byName.has(name)) addError(`missing negative-test metadata: ${name}`);
  }
  for (const test of negativeTests) {
    if (!test.name) addError("negative-test record missing name");
    if (test.passed !== true) addError(`negative-test did not pass: ${test.name || "<unnamed>"}`);
    if (!(Number(test.exitCode) > 0)) addError(`negative-test exit code must be non-zero: ${test.name || "<unnamed>"}`);
  }
}

const result = {
  verdict: errors.length === 0 ? "PASS" : "FAIL",
  timestamp: new Date().toISOString(),
  activeBaseline: {
    currentWave,
    activeTaskBrief,
    executableSha256: acceptedBaselineHash,
  },
  activeWave: currentWave,
  checkedFiles: [...new Set(checkedFiles)].sort(),
  warnings,
  errors,
  negativeTests,
};

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(path.join(outputDir, "control-pack-validation.json"), JSON.stringify(result, null, 2) + "\n", "utf8");
fs.writeFileSync(
  path.join(outputDir, "control-pack-validation.txt"),
  [
    `verdict: ${result.verdict}`,
    `timestamp: ${result.timestamp}`,
    `activeWave: ${result.activeWave}`,
    `activeTaskBrief: ${activeTaskBrief || ""}`,
    `baselineHash: ${acceptedBaselineHash || ""}`,
    `checkedFiles: ${result.checkedFiles.length}`,
    `warnings: ${warnings.length}`,
    `errors: ${errors.length}`,
    `negativeTests: ${negativeTests.length}`,
    ...errors.map((error) => `ERROR: ${error}`),
    ...warnings.map((warning) => `WARNING: ${warning}`),
    "",
  ].join("\n"),
  "utf8",
);

console.log(JSON.stringify(result, null, 2));
if (errors.length) process.exit(1);
