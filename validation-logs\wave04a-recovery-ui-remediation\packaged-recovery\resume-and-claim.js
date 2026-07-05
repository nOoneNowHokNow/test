(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const inspect = async () => {
    const projectId = "project_wave04a_recovery_remediation";
    const state = await window.__TAURI_INTERNALS__.invoke("load_project_brain");
    const run = (state.agentRuns || [])
      .filter((candidate) => candidate.projectId === projectId)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
    const payload = run?.payload;
    return {
      id: run?.id,
      status: run?.status,
      payloadStatus: payload?.status,
      activeModelJobCount: payload?.activeModelJobCount,
      readyQueueLength: payload?.readyQueue?.length ?? null,
      runningLeaves: payload?.taskGraph?.filter((task) => task.status === "running").map((task) => task.id) ?? [],
      interruptedLeaves: payload?.taskGraph?.filter((task) => task.status === "interrupted").map((task) => task.id) ?? [],
      graphVersion: payload?.graphVersion,
    };
  };
  const click = async (label) => {
    const button = Array.from(document.querySelectorAll("button")).find((candidate) => candidate.innerText.trim() === label);
    if (!button) throw new Error(`Button not found: ${label}`);
    if (button.disabled) throw new Error(`Button disabled: ${label}`);
    button.click();
    await sleep(1500);
  };
  const before = await inspect();
  await click("Resume");
  const afterResume = await inspect();
  await click("Run next leaf");
  const started = Date.now();
  let afterClaim = await inspect();
  while (Date.now() - started < 30000 && afterClaim.activeModelJobCount !== 1) {
    await sleep(1000);
    afterClaim = await inspect();
  }
  return { before, afterResume, afterClaim };
})()
