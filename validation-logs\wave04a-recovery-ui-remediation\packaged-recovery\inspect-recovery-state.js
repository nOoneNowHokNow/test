(async () => {
  const projectId = "project_wave04a_recovery_remediation";
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const state = await invoke("load_project_brain");
  const runs = (state.agentRuns || [])
    .filter((run) => run.projectId === projectId)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const run = runs[0] || null;
  const payload = run?.payload;
  const memory = await invoke("system_resource_snapshot");
  const buttons = Array.from(document.querySelectorAll("button")).map((button) => ({
    text: button.innerText.trim(),
    title: button.title,
    aria: button.getAttribute("aria-label"),
    disabled: button.disabled,
  }));
  const textareas = Array.from(document.querySelectorAll("textarea")).map((textarea) => ({
    value: textarea.value,
    placeholder: textarea.placeholder,
  }));
  return {
    memoryFreeMb: Math.round(memory.availableMemoryBytes / 1024 / 1024),
    run: run
      ? {
          id: run.id,
          status: run.status,
          summary: run.summary,
          completedAt: run.completedAt,
          payloadStatus: payload?.status,
          activeModelJobCount: payload?.activeModelJobCount,
          readyQueueLength: payload?.readyQueue?.length ?? null,
          runningLeaves: payload?.taskGraph?.filter((task) => task.status === "running").map((task) => task.id) ?? [],
          interruptedLeaves: payload?.taskGraph?.filter((task) => task.status === "interrupted").map((task) => task.id) ?? [],
          graphVersion: payload?.graphVersion,
          latestLedger: payload?.modelCallLedger?.slice(-5) ?? [],
        }
      : null,
    recoveryButtons: buttons.filter((button) =>
      ["Review", "Resume", "Abandon", "Stop", "Run next leaf", "Pause", "Send"].includes(button.text || button.title || button.aria || ""),
    ),
    textareas,
    bodyText: document.body.innerText.slice(0, 6000),
  };
})()
