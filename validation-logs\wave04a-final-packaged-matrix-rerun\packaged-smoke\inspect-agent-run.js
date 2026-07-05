(async () => {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  const projectId = "project_wave04a_benchmark_a";
  const brain = await invoke("load_project_brain", { projectId });
  const runs = (brain.agentRuns || []).filter((run) => run.projectId === projectId);
  const latest = runs[runs.length - 1] || null;
  const runId = latest?.id;
  return {
    projectId,
    latestRun: latest
      ? {
          id: latest.id,
          status: latest.status,
          mode: latest.mode,
          intent: latest.intent,
          summary: latest.summary,
          createdAt: latest.createdAt,
          updatedAt: latest.updatedAt,
          completedAt: latest.completedAt,
          payload: latest.payload,
        }
      : null,
    auditEvents: (brain.runAuditEvents || [])
      .filter((event) => event.runId === runId)
      .slice(-60)
      .map((event) => ({
        id: event.id,
        type: event.type,
        message: event.message,
        createdAt: event.createdAt,
        metadata: event.metadata,
      })),
    modelArtifacts: (brain.modelArtifacts || [])
      .filter((artifact) => artifact.runId === runId)
      .slice(-40)
      .map((artifact) => ({
        id: artifact.id,
        role: artifact.role,
        artifactType: artifact.artifactType,
        summary: artifact.summary,
        payloadPreview: artifact.payloadPreview,
        createdAt: artifact.createdAt,
      })),
    toolActions: (brain.toolActions || [])
      .filter((action) => action.runId === runId)
      .map((action) => ({
        id: action.id,
        type: action.type,
        status: action.status,
        executionStatus: action.executionStatus,
        title: action.title,
        path: action.path,
        command: action.command,
        createdAt: action.createdAt,
        updatedAt: action.updatedAt,
      })),
    toolResults: (brain.toolResults || [])
      .filter((result) => result.runId === runId)
      .map((result) => ({
        id: result.id,
        actionId: result.actionId,
        status: result.status,
        exitCode: result.exitCode,
        summary: result.summary,
        error: result.error,
        createdAt: result.createdAt,
      })),
  };
})()
