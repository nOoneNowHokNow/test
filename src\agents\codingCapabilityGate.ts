import { normalizeSettings } from "../localAi";
import type { LocalModelSettings, ToolActionProposal } from "../types";

export type CodingRequirementStatus = "planned" | "validated" | "missing" | "failed";

export type CodingRequirement = {
  id: string;
  originalRequirement: string;
  plannedImplementation: string;
  validationMethod: string;
  status: CodingRequirementStatus;
  evidence?: string;
};

export type CodingProviderAuthority = {
  ok: boolean;
  provider: LocalModelSettings["runtime"];
  endpoint: string;
  modelId: string;
  diagnostics: string[];
};

export type CodingArtifactValidationReport = {
  passed: boolean;
  artifactPath?: string;
  failures: string[];
  warnings: string[];
  requirements: CodingRequirement[];
  repairAttempts: number;
  finalStatus: "ready_to_apply" | "validation_failed";
  summary: string;
};

export type BoundedArtifactRetryPlan = {
  attemptsAllowed: 1;
  canCombineContinuation: boolean;
  mode: "full_regeneration";
  reason: string;
};

type WriteActionCandidate = Pick<ToolActionProposal, "contentPreview" | "path" | "type">;

const ROLE_KEYS = [
  "router",
  "requirement_reasoner",
  "planner",
  "coder",
  "test_analyzer",
  "reviewer",
  "summary",
] as const;

const PLACEHOLDER_PATTERNS = [
  /\bTODO\b/i,
  /\bFIXME\b/i,
  /\bplaceholder\b/i,
  /\bstub\b/i,
  /\bnot implemented\b/i,
  /game logic goes here/i,
  /your code here/i,
  /coming soon/i,
];

const SURVIVAL_SHOOTER_REQUIREMENTS: Array<Omit<CodingRequirement, "status" | "evidence">> = [
  {
    id: "REQ-SINGLE-FILE",
    originalRequirement: "Deliver one complete self-contained index.html file.",
    plannedImplementation: "Use inline CSS and JavaScript without external game source files.",
    validationMethod: "Check write action count, target path, script src, and stylesheet links.",
  },
  {
    id: "REQ-COMPLETE-HTML",
    originalRequirement: "Generate a complete HTML5 Canvas document.",
    plannedImplementation: "Include doctype, html, body, canvas, style, and script sections.",
    validationMethod: "Parse required document tags and closing script/html tags.",
  },
  {
    id: "REQ-CLASSES",
    originalRequirement: "Implement Player, Bullet, Enemy, and Particle classes.",
    plannedImplementation: "Declare all four classes in the inline game script.",
    validationMethod: "Regex check class declarations.",
  },
  {
    id: "REQ-MOVEMENT",
    originalRequirement: "Support WASD and Arrow key movement, including diagonal movement, with bounds.",
    plannedImplementation: "Track keydown/keyup input, update both axes, normalize or clamp movement, and keep the player in canvas bounds.",
    validationMethod: "Check keyboard handlers, movement keys, vector movement, and bounds logic.",
  },
  {
    id: "REQ-AIM-SHOOT",
    originalRequirement: "Support mouse aiming and click shooting.",
    plannedImplementation: "Track mouse position and create bullets on click or mousedown toward the pointer.",
    validationMethod: "Check mouse handlers, bullet creation, and angle/vector math.",
  },
  {
    id: "REQ-ENEMIES",
    originalRequirement: "Spawn enemies from canvas edges and make them chase the player.",
    plannedImplementation: "Create timed enemy spawns at edge positions and move enemies toward the player.",
    validationMethod: "Check enemy spawn, edge coordinate logic, and player-targeting movement.",
  },
  {
    id: "REQ-COLLISIONS",
    originalRequirement: "Handle bullet-enemy and enemy-player collision.",
    plannedImplementation: "Detect distances/intersections, remove hit objects, update score, and reduce health.",
    validationMethod: "Check collision functions and score/health mutations.",
  },
  {
    id: "REQ-SCORE-HEALTH-DIFFICULTY",
    originalRequirement: "Show score, health, and increasing difficulty.",
    plannedImplementation: "Render HUD state and scale spawn rate, enemy speed, or level over time/score.",
    validationMethod: "Check score, health, and difficulty/level variables with update logic.",
  },
  {
    id: "REQ-STATES-RESTART",
    originalRequirement: "Implement Start, Playing, Game Over, and Restart states.",
    plannedImplementation: "Use explicit game state handling and restart input/button logic.",
    validationMethod: "Check state constants/strings and restart/reset code.",
  },
  {
    id: "REQ-PARTICLES",
    originalRequirement: "Add simple hit/explosion particles.",
    plannedImplementation: "Spawn and animate Particle instances on hits or player damage.",
    validationMethod: "Check Particle usage and update/draw lifecycle.",
  },
  {
    id: "REQ-NO-PLACEHOLDERS",
    originalRequirement: "No placeholders, TODOs, or incomplete logic.",
    plannedImplementation: "Return complete gameplay code only.",
    validationMethod: "Scan for placeholder and incomplete markers.",
  },
];

export function resolveCodingProviderAuthority(settings: LocalModelSettings): CodingProviderAuthority {
  const normalized = normalizeSettings(settings);
  const diagnostics: string[] = [];
  const endpoint = normalized.endpointUrl.trim();
  const modelId = normalized.modelName.trim();

  if (!endpoint) {
    diagnostics.push("No endpoint is configured.");
  }
  if (!modelId) {
    diagnostics.push("No model is configured.");
  }
  if (normalized.runtime === "ollama" && !/127\.0\.0\.1|localhost/i.test(endpoint)) {
    diagnostics.push("Ollama coding tasks must target a local Ollama endpoint.");
  }
  if (normalized.runtime !== "ollama") {
    diagnostics.push(`Coding benchmark authority expected Ollama; current runtime is ${normalized.runtime}.`);
  }

  return {
    ok: diagnostics.length === 0,
    provider: normalized.runtime,
    endpoint,
    modelId,
    diagnostics,
  };
}

export function createCodingModelSettings(settings: LocalModelSettings): LocalModelSettings {
  const normalized = normalizeSettings(settings);
  if (normalized.runtime !== "ollama") {
    return normalized;
  }

  const selectedModel = normalized.modelName.trim();
  return {
    ...normalized,
    contextSize: Math.max(normalized.contextSize, 8192),
    maxOutputTokens: Math.max(normalized.maxOutputTokens, 8192),
    roleModelNames: Object.fromEntries(ROLE_KEYS.map((role) => [role, selectedModel])),
  };
}

export function extractCodingRequirementChecklist(taskText: string): CodingRequirement[] {
  const text = taskText.trim();
  const requirements: CodingRequirement[] = [];
  const push = (req: Omit<CodingRequirement, "status" | "evidence">) => {
    if (!requirements.some((existing) => existing.id === req.id)) {
      requirements.push({ ...req, status: "planned" });
    }
  };

  if (isSingleSelfContainedHtmlRequest(text)) {
    push(SURVIVAL_SHOOTER_REQUIREMENTS[0]);
    push(SURVIVAL_SHOOTER_REQUIREMENTS[1]);
  }

  if (/\bsurvival\b|\bshooter\b|\benemy\b|\bcanvas\b|\bgame\b/i.test(text)) {
    SURVIVAL_SHOOTER_REQUIREMENTS.forEach(push);
  }

  const explicitLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[-*]|\d+[.)]/.test(line))
    .map((line) => line.replace(/^[-*\d.)\s]+/, "").trim())
    .filter(Boolean);

  explicitLines.forEach((line, index) =>
    push({
      id: `REQ-EXPLICIT-${index + 1}`,
      originalRequirement: line,
      plannedImplementation: "Implement the explicit user requirement in the proposed artifact.",
      validationMethod: "Review final artifact against the user requirement.",
    }),
  );

  if (requirements.length === 0) {
    push({
      id: "REQ-CODING-OUTPUT",
      originalRequirement: "Produce complete file changes for the requested coding task.",
      plannedImplementation: "Return safe write_file actions with complete content.",
      validationMethod: "Check action parsing and artifact completeness.",
    });
  }

  return requirements;
}

export function isSingleSelfContainedHtmlRequest(taskText: string): boolean {
  return (
    /\bsingle[-\s]?file\b/i.test(taskText) ||
    /\bone\s+(?:complete\s+)?(?:file|index\.html)\b/i.test(taskText) ||
    /\bself[-\s]?contained\b/i.test(taskText)
  ) && /\bhtml\b|index\.html|canvas/i.test(taskText);
}

export function validateCodingArtifact(input: {
  taskText: string;
  actions: WriteActionCandidate[];
  repairAttempts?: number;
}): CodingArtifactValidationReport {
  const repairAttempts = input.repairAttempts ?? 0;
  const requirements = extractCodingRequirementChecklist(input.taskText);
  const failures: string[] = [];
  const warnings: string[] = [];
  const writeActions = input.actions.filter((action) => action.type === "write_file");
  const singleFile = isSingleSelfContainedHtmlRequest(input.taskText);

  if (writeActions.length === 0) {
    failures.push("No write_file action was proposed.");
  }
  if (singleFile && writeActions.length !== 1) {
    failures.push(`Expected exactly one write_file action for the single-file request, found ${writeActions.length}.`);
  }

  const action = writeActions[0];
  const artifactPath = action?.path;
  const content = action?.contentPreview ?? "";
  if (singleFile && artifactPath && !artifactPath.replace(/\\/g, "/").toLowerCase().endsWith("index.html")) {
    failures.push(`Expected single-file artifact path index.html, found ${artifactPath}.`);
  }
  if (!content.trim()) {
    failures.push("The proposed file content is empty.");
  }

  const lowerContent = content.toLowerCase();
  const setRequirement = (id: string, passed: boolean, evidence: string) => {
    const req = requirements.find((candidate) => candidate.id === id);
    if (!req) return;
    req.status = passed ? "validated" : "failed";
    req.evidence = evidence;
    if (!passed) failures.push(`${id}: ${evidence}`);
  };

  const placeholder = PLACEHOLDER_PATTERNS.find((pattern) => pattern.test(content));
  const completeHtml =
    /<!doctype\s+html/i.test(content) &&
    /<html[\s>]/i.test(content) &&
    /<body[\s>]/i.test(content) &&
    /<canvas\b/i.test(content) &&
    /<script\b/i.test(content) &&
    /<\/script>/i.test(content) &&
    /<\/html>/i.test(content);
  const selfContained =
    !/<script[^>]+src=/i.test(content) &&
    !/<link[^>]+rel=["']?stylesheet/i.test(content) &&
    !/\b(game|main|app)\.js\b/i.test(content) &&
    !/\b(style|main|app)\.css\b/i.test(content);
  const classes =
    /\bclass\s+Player\b/.test(content) &&
    /\bclass\s+Bullet\b/.test(content) &&
    /\bclass\s+Enemy\b/.test(content) &&
    /\bclass\s+Particle\b/.test(content);
  const movement =
    /keydown/i.test(content) &&
    /keyup/i.test(content) &&
    /KeyW|ArrowUp|["']w["']/i.test(content) &&
    /KeyA|ArrowLeft|["']a["']/i.test(content) &&
    /KeyS|ArrowDown|["']s["']/i.test(content) &&
    /KeyD|ArrowRight|["']d["']/i.test(content) &&
    /Math\.(?:hypot|min|max)|clamp|canvas\.width|canvas\.height/i.test(content);
  const aimShoot =
    /mousemove/i.test(content) &&
    /mousedown|click/i.test(content) &&
    /new\s+Bullet|bullets\.push/i.test(content) &&
    /atan2|Math\.cos|Math\.sin/i.test(content);
  const enemies =
    /spawnEnemy|new\s+Enemy|enemies\.push/i.test(content) &&
    /edge|side|canvas\.width|canvas\.height/i.test(content) &&
    /player\.x|player\.y/i.test(content);
  const collisions =
    /collision|collide|distance|Math\.hypot/i.test(content) &&
    /score\s*(?:\+\+|\+=|=)/i.test(content) &&
    /health\s*(?:--|-=|=)/i.test(content);
  const scoreHealthDifficulty =
    /\bscore\b/i.test(content) &&
    /\bhealth\b/i.test(content) &&
    /difficulty|level|spawnInterval|enemySpeed|wave/i.test(content);
  const statesRestart =
    /start/i.test(content) &&
    /playing/i.test(content) &&
    /game\s*over|gameOver/i.test(content) &&
    /restart|resetGame/i.test(content);
  const particles = /new\s+Particle|particles\.push/i.test(content) && /particles/i.test(content);

  setRequirement("REQ-SINGLE-FILE", !singleFile || (writeActions.length === 1 && selfContained), selfContained ? "single self-contained write action" : "external file references or multiple files detected");
  setRequirement("REQ-COMPLETE-HTML", completeHtml, "complete HTML document with canvas and inline script");
  setRequirement("REQ-CLASSES", classes, "Player/Bullet/Enemy/Particle class declarations");
  setRequirement("REQ-MOVEMENT", movement, "keyboard movement and bounds logic");
  setRequirement("REQ-AIM-SHOOT", aimShoot, "mouse aiming and bullet shooting logic");
  setRequirement("REQ-ENEMIES", enemies, "enemy spawn and chase logic");
  setRequirement("REQ-COLLISIONS", collisions, "collision handling with score and health updates");
  setRequirement("REQ-SCORE-HEALTH-DIFFICULTY", scoreHealthDifficulty, "score, health, and difficulty logic");
  setRequirement("REQ-STATES-RESTART", statesRestart, "start/playing/game over/restart state logic");
  setRequirement("REQ-PARTICLES", particles, "particle creation and lifecycle logic");
  setRequirement("REQ-NO-PLACEHOLDERS", !placeholder, placeholder ? `placeholder marker matched ${placeholder}` : "no placeholder markers found");

  const scriptSyntax = validateInlineScriptSyntax(content);
  if (!scriptSyntax.ok) {
    failures.push(`JavaScript syntax validation failed: ${scriptSyntax.message}`);
  }
  if (detectTruncatedArtifact(content)) {
    failures.push("The proposed artifact appears truncated or structurally incomplete.");
  }

  for (const req of requirements) {
    if (req.status === "planned") {
      req.status = failures.length === 0 ? "validated" : "missing";
      req.evidence = failures.length === 0 ? "covered by complete artifact validation" : "not directly validated";
    }
  }

  if (writeActions.length > 1 && !singleFile) {
    warnings.push("Multiple write actions proposed; downstream approval still applies per file.");
  }

  const passed = failures.length === 0 && requirements.every((requirement) => requirement.status === "validated");
  return {
    passed,
    artifactPath,
    failures: Array.from(new Set(failures)),
    warnings,
    requirements,
    repairAttempts,
    finalStatus: passed ? "ready_to_apply" : "validation_failed",
    summary: passed
      ? `Coding artifact validation passed for ${artifactPath ?? "proposed artifact"}.`
      : `Coding artifact validation failed: ${Array.from(new Set(failures)).slice(0, 3).join(" ")}`,
  };
}

export function shouldAttemptCodingRepair(report: CodingArtifactValidationReport): boolean {
  return !report.passed && report.repairAttempts < 1;
}

export function createBoundedArtifactRetryPlan(report: CodingArtifactValidationReport): BoundedArtifactRetryPlan | null {
  if (!shouldAttemptCodingRepair(report)) return null;
  return {
    attemptsAllowed: 1,
    canCombineContinuation: false,
    mode: "full_regeneration",
    reason: "Structured JSON/HTML artifacts are regenerated once instead of appending uncontrolled continuation output.",
  };
}

export function buildCodingRepairPrompt(input: {
  originalTask: string;
  previousOutput: string;
  report: CodingArtifactValidationReport;
}): string {
  const retryPlan = createBoundedArtifactRetryPlan(input.report);
  return [
    "Create a fresh corrected coding proposal. Return only one valid JSON action envelope.",
    "This is the only automatic repair attempt.",
    `Retry mode: ${retryPlan?.mode ?? "none"}.`,
    "Do not review, validate, summarize, or patch partially. Generate the complete intended file from scratch.",
    "Do not add explanations, markdown fences, or prose outside JSON.",
    "The corrected artifact must satisfy every failed requirement below and must still satisfy the original task.",
    "The JSON must close correctly. The HTML contentPreview must include a complete inline <script> and close with </script></body></html>.",
    "Never use TODO, placeholders, empty constructors, omitted sections, or comments standing in for implementation.",
    "Use exactly one write_file action with path index.html for single-file HTML requests.",
    "",
    "Original task:",
    input.originalTask,
    "",
    "Failed validation:",
    input.report.failures.map((failure) => `- ${failure}`).join("\n"),
    "",
    "Previous response:",
    input.previousOutput.slice(0, 20_000),
  ].join("\n");
}

export function buildCodingRequirementPromptAddendum(taskText: string): string {
  const checklist = extractCodingRequirementChecklist(taskText);
  return [
    "Coding workflow contract:",
    "- Return one valid JSON object only.",
    "- Use actions with action/type write_file, path, contentPreview, and reason.",
    "- File content must be complete; never use ellipses, TODO, placeholder, or partial snippets.",
    "- Empty class constructors or comments that say logic goes here are invalid.",
    "- Complete HTML must include closing </script>, </body>, and </html> tags inside contentPreview.",
    "- Filesystem success is not task success; validation must pass before claiming completion.",
    "- If the task asks for one self-contained HTML file, create exactly index.html with inline CSS and JavaScript only.",
    "- Include no external game source files for a single-file HTML request.",
    "Requirement checklist to implement:",
    ...checklist.map((req) => `- ${req.id}: ${req.originalRequirement}`),
  ].join("\n");
}

export function formatCodingValidationForUser(report: CodingArtifactValidationReport): string {
  if (report.passed) {
    return `${report.summary} Requirement checks: ${report.requirements.length} passed.`;
  }
  return [
    report.summary,
    `Repair attempts used: ${report.repairAttempts}.`,
    "No task success is reported until these failures are fixed:",
    ...report.failures.map((failure) => `- ${failure}`),
  ].join("\n");
}

function detectTruncatedArtifact(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed) return true;
  if (/\.\.\.\s*$/.test(trimmed)) return true;
  if (/<script\b/i.test(content) && !/<\/script>/i.test(content)) return true;
  if (/<style\b/i.test(content) && !/<\/style>/i.test(content)) return true;
  if (/<html\b/i.test(content) && !/<\/html>/i.test(content)) return true;
  const openBraces = (content.match(/{/g) ?? []).length;
  const closeBraces = (content.match(/}/g) ?? []).length;
  return Math.abs(openBraces - closeBraces) > 2;
}

function validateInlineScriptSyntax(content: string): { ok: true } | { ok: false; message: string } {
  const scripts = Array.from(content.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)).map((match) => match[1]);
  if (scripts.length === 0 && /<html|<canvas/i.test(content)) {
    return { ok: false, message: "No inline script was found." };
  }
  for (const script of scripts) {
    try {
      new Function(script);
    } catch (caught) {
      return {
        ok: false,
        message: caught instanceof Error ? caught.message : "Unknown syntax error.",
      };
    }
  }
  return { ok: true };
}
