export type ReleaseReadinessStatus = "ready" | "manual-check" | "blocked";

export type ReleaseReadinessItem = {
  id: string;
  label: string;
  status: ReleaseReadinessStatus;
  check: string;
};

export type ReleaseValidationRow = {
  feature: string;
  browserPreview: string;
  desktopApp: string;
  validation: string;
};

export type ReleaseLimitation = {
  area: string;
  limitation: string;
  nextStep: string;
};

export const releaseReadinessChecklist: ReleaseReadinessItem[] = [
  {
    id: "local-ai",
    label: "Local AI endpoint",
    status: "manual-check",
    check: "Start a local runtime and run Settings > Health check.",
  },
  {
    id: "project-brain",
    label: "Project Brain",
    status: "ready",
    check: "Create a project, add tasks, and verify localStorage persistence.",
  },
  {
    id: "sqlite-read",
    label: "SQLite read mode",
    status: "manual-check",
    check: "Export localStorage, inspect SQLite, load snapshot preview, then enable read mode only if guards pass.",
  },
  {
    id: "file-write",
    label: "Guarded file write",
    status: "manual-check",
    check: "Approve, preview diff, final-confirm, execute in desktop, and verify backup creation on overwrite.",
  },
  {
    id: "command-runner",
    label: "Guarded command runner",
    status: "manual-check",
    check: "Approve a harmless validation command and confirm stdout, stderr, exit code, duration, and history are recorded.",
  },
  {
    id: "installer",
    label: "Windows installer bundles",
    status: "manual-check",
    check: "Build MSI/NSIS bundles, install on Windows, open Cluex, and verify Settings backend status.",
  },
];

export const releaseValidationMatrix: ReleaseValidationRow[] = [
  {
    feature: "Command Center local chat",
    browserPreview: "Can edit settings and call browser-accessible local endpoints.",
    desktopApp: "Can use the same local endpoint profile.",
    validation: "Health check plus one local prompt response.",
  },
  {
    feature: "Project Brain",
    browserPreview: "localStorage source is active.",
    desktopApp: "localStorage is active; SQLite read mode is optional and guarded.",
    validation: "Create project, reload, verify project and task counts.",
  },
  {
    feature: "File Center read",
    browserPreview: "Can show UI only; native reads are unavailable.",
    desktopApp: "Can list and read project files through Tauri.",
    validation: "List project root and read README or another safe text file.",
  },
  {
    feature: "Guarded file write",
    browserPreview: "Can create and review proposals only.",
    desktopApp: "Can execute after approval, diff preview, and final confirmation.",
    validation: "Write a small file inside project root and verify activity/result records.",
  },
  {
    feature: "Guarded command runner",
    browserPreview: "Can create and approve proposals only.",
    desktopApp: "Can execute approved commands with cwd and blocklist validation.",
    validation: "Run npm test or npm run build from Code Runner preset.",
  },
  {
    feature: "Command cancellation",
    browserPreview: "Not executable.",
    desktopApp: "Planned but not enabled until native run handles exist.",
    validation: "Verify UI shows cancellation as planned, not enabled.",
  },
];

export const releaseKnownLimitations: ReleaseLimitation[] = [
  {
    area: "Local AI",
    limitation: "Cluex does not bundle a model or runtime.",
    nextStep: "Install and start Ollama, LM Studio, llama.cpp server, or another local OpenAI-compatible runtime.",
  },
  {
    area: "SQLite",
    limitation: "SQLite is available as guarded read mode, not the default write source.",
    nextStep: "Implement a full write migration only after backup, parity, and rollback checks are proven.",
  },
  {
    area: "File writes",
    limitation: "Writes require desktop runtime and remain blocked in protected directories.",
    nextStep: "Add richer diff views and task-linked write results later.",
  },
  {
    area: "Command runner",
    limitation: "Commands are bounded and logged, but stdout/stderr are returned after process completion.",
    nextStep: "Add native run registry and chunked output polling before streaming.",
  },
  {
    area: "Command cancellation",
    limitation: "Manual cancel is intentionally not enabled yet.",
    nextStep: "Add native run ids, status polling, and process-tree cleanup.",
  },
  {
    area: "Research and automation",
    limitation: "Network research and recurring automation are not active MVP capabilities.",
    nextStep: "Add explicit opt-in permission paths before enabling network or scheduled work.",
  },
];

export function getReleaseReadinessSummary() {
  const ready = releaseReadinessChecklist.filter((item) => item.status === "ready").length;
  const manualCheck = releaseReadinessChecklist.filter((item) => item.status === "manual-check").length;
  const blocked = releaseReadinessChecklist.filter((item) => item.status === "blocked").length;

  return {
    ready,
    manualCheck,
    blocked,
    total: releaseReadinessChecklist.length,
    releasable: blocked === 0,
  };
}

