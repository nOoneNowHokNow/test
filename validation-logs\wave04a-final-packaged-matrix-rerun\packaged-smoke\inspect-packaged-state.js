(async () => {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  const memory = invoke ? await invoke("system_resource_snapshot") : null;
  const storageMode = window.localStorage.getItem("cluex-storage-mode");
  const selectedProjectId = window.localStorage.getItem("cluex-selected-project-id");
  let brain = null;
  if (invoke && selectedProjectId) {
    try {
      brain = await invoke("load_project_brain", { projectId: selectedProjectId });
    } catch (error) {
      brain = { error: error instanceof Error ? error.message : String(error) };
    }
  }
  const text = document.body?.innerText ?? "";
  return {
    url: location.href,
    title: document.title,
    storageMode,
    selectedProjectId,
    memory,
    sendDisabled: Boolean(
      Array.from(document.querySelectorAll("button")).find((button) => {
        const label = button.getAttribute("aria-label") || button.textContent || "";
        return label.toLowerCase().includes("send");
      })?.disabled,
    ),
    statusText: text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .filter((line) =>
        /running|blocked|failed|completed|active|checkpoint|validation|local model|model job|pause|resume/i.test(
          line,
        ),
      )
      .slice(0, 80),
    brainSummary: brain
      ? {
          projects: brain.projects?.length ?? null,
          selectedProjectId,
          runs: brain.runs?.slice(-5).map((run) => ({
            id: run.id,
            status: run.status,
            phase: run.phase,
            createdAt: run.createdAt,
            updatedAt: run.updatedAt,
            summary: run.summary,
          })),
          checkpoints: brain.checkpoints?.slice(-10).map((checkpoint) => ({
            id: checkpoint.id,
            runId: checkpoint.runId,
            type: checkpoint.type,
            status: checkpoint.status,
            createdAt: checkpoint.createdAt,
          })),
          modelCalls: brain.modelCallLedger?.slice(-10).map((call) => ({
            id: call.id,
            runId: call.runId,
            role: call.role,
            status: call.status,
            startedAt: call.startedAt,
            completedAt: call.completedAt,
            error: call.error,
          })),
          toolActions: brain.toolActions?.slice(-10).map((action) => ({
            id: action.id,
            runId: action.runId,
            status: action.status,
            kind: action.kind,
            createdAt: action.createdAt,
          })),
          toolResults: brain.toolResults?.slice(-10).map((result) => ({
            id: result.id,
            actionId: result.actionId,
            status: result.status,
            exitCode: result.exitCode,
            createdAt: result.createdAt,
          })),
        }
      : null,
  };
})()
