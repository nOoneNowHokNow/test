(async () => {
  const projectId = "project_wave04a_recovery_remediation";
  const state = await window.__TAURI_INTERNALS__.invoke("load_project_brain");
  const run = (state.agentRuns || []).filter((candidate) => candidate.projectId === projectId).sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt))[0];
  const payload = run && run.payload;
  const memory = await window.__TAURI_INTERNALS__.invoke("system_resource_snapshot");
  return {
    freeMb: Math.round(memory.availableMemoryBytes / 1024 / 1024),
    id: run && run.id,
    status: run && run.status,
    payloadStatus: payload && payload.status,
    activeModelJobCount: payload && payload.activeModelJobCount,
    blocker: payload && payload.blocker,
    leaves: payload && payload.taskGraph.filter((task)=>task.type === "leaf").map((task)=>({id: task.id, title: task.title, status: task.status, blocker: task.blocker})),
    latestLedger: payload && payload.modelCallLedger.slice(-3),
    updatedAt: run && run.updatedAt,
  };
})()
