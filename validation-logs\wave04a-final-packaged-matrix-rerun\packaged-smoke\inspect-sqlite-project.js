(async () => {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (!invoke) {
    return { error: "window.__TAURI_INTERNALS__.invoke is unavailable" };
  }
  const projectId = "project_wave04a_benchmark_a";
  const brain = await invoke("load_project_brain", { projectId });
  return {
    projectId,
    runs: brain.runs?.slice(-10).map((run) => ({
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
      leaves: run.payload?.graph?.leaves?.map((leaf) => ({
        id: leaf.id,
        status: leaf.status,
        kind: leaf.kind,
        title: leaf.title,
      })),
    })),
    checkpoints: brain.checkpoints?.slice(-20).map((checkpoint) => ({
      id: checkpoint.id,
      runId: checkpoint.runId,
      type: checkpoint.type,
      status: checkpoint.status,
      createdAt: checkpoint.createdAt,
      summary: checkpoint.summary,
    })),
    modelCallLedger: brain.modelCallLedger?.slice(-20).map((call) => ({
      id: call.id,
      runId: call.runId,
      roleId: call.roleId || call.role,
      status: call.status,
      startedAt: call.startedAt,
      completedAt: call.completedAt,
      error: call.error,
    })),
    toolActions: brain.toolActions?.slice(-20).map((action) => ({
      id: action.id,
      runId: action.runId,
      status: action.status,
      kind: action.kind,
      createdAt: action.createdAt,
    })),
    toolResults: brain.toolResults?.slice(-20).map((result) => ({
      id: result.id,
      actionId: result.actionId,
      status: result.status,
      exitCode: result.exitCode,
      createdAt: result.createdAt,
    })),
  };
})()
