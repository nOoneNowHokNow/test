(() => {
  const entries = Object.fromEntries(
    Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)]),
  );
  let brain = null;
  try {
    brain = JSON.parse(entries["cluex.projectBrain.v1"] || "null");
  } catch (error) {
    brain = { parseError: error instanceof Error ? error.message : String(error) };
  }
  return {
    keys: Object.keys(entries),
    storageModeRaw: entries["cluex.projectBrain.storageMode.v1"],
    selectedProjectIdRaw: entries["cluex.selectedProjectId.v1"] || entries["cluex-selected-project-id"] || null,
    brainSummary: brain
      ? {
          activeProjectId: brain.activeProjectId,
          selectedProjectId: brain.selectedProjectId,
          projects: brain.projects?.slice(0, 5).map((project) => ({
            id: project.id,
            name: project.name,
            status: project.status,
          })),
          runs: brain.runs?.slice(-5).map((run) => ({
            id: run.id,
            projectId: run.projectId,
            status: run.status,
            phase: run.phase,
            createdAt: run.createdAt,
            updatedAt: run.updatedAt,
            summary: run.summary,
            payloadStatus: run.payload?.status,
            activeModelJobCount: run.payload?.activeModelJobCount,
            readyQueueLength: run.payload?.readyQueue?.length,
          })),
          checkpoints: brain.checkpoints?.slice(-10).map((checkpoint) => ({
            id: checkpoint.id,
            runId: checkpoint.runId,
            type: checkpoint.type,
            status: checkpoint.status,
            createdAt: checkpoint.createdAt,
          })),
          modelCallLedger: brain.modelCallLedger?.slice(-10).map((call) => ({
            id: call.id,
            runId: call.runId,
            roleId: call.roleId || call.role,
            status: call.status,
            startedAt: call.startedAt,
            completedAt: call.completedAt,
            error: call.error,
          })),
        }
      : null,
  };
})()
