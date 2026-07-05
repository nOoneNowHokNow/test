(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const setNative = (element, value) => {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const memory = async (label) => {
    const sample = await invoke("system_resource_snapshot");
    return {
      label,
      availableMemoryMb: Math.round(sample.availableMemoryBytes / 1024 / 1024),
      totalMemoryMb: Math.round(sample.totalMemoryBytes / 1024 / 1024),
      source: sample.source,
      capturedAtUnixMs: sample.capturedAtUnixMs,
    };
  };
  const loadState = async () => invoke("load_project_brain");
  const latestRunForProject = (state, projectId) =>
    (state.agentRuns || []).find((run) => run.projectId === projectId) || null;
  const summarizeRun = (run) => {
    if (!run?.payload) return { run };
    const payload = run.payload;
    return {
      id: run.id,
      status: run.status,
      summary: run.summary,
      payloadStatus: payload.status,
      blocker: payload.blocker,
      readyQueueLength: payload.readyQueue?.length ?? 0,
      checkpointCount: payload.checkpoints?.length ?? 0,
      activeModelJobCount: payload.activeModelJobCount,
      roleProfiles: payload.roleProfiles,
      leafStatuses: (payload.taskGraph || []).reduce((acc, task) => {
        if (task.type === "leaf") acc[task.status] = (acc[task.status] || 0) + 1;
        return acc;
      }, {}),
      leaves: (payload.taskGraph || [])
        .filter((task) => task.type === "leaf")
        .map((task) => ({
          id: task.id,
          title: task.title,
          status: task.status,
          attempt: task.attempt,
          maxAttempts: task.maxAttempts,
          blocker: task.blocker,
          validationResultId: task.validationResultId,
          reviewResultId: task.reviewResultId,
          operationEvidence: task.operationEvidence,
        })),
      checkpoints: payload.checkpoints,
      modelCallLedger: payload.modelCallLedger,
    };
  };
  const snapshot = async (label, projectId) => {
    const state = await loadState();
    const run = latestRunForProject(state, projectId);
    return {
      label,
      memory: await memory(label),
      text: document.body.innerText,
      run: summarizeRun(run),
      toolActions: (state.toolActions || []).filter((action) => action.projectId === projectId),
      toolResults: (state.toolResults || []).filter((result) => result.projectId === projectId),
      activityEvents: (state.activityEvents || []).filter((event) => event.projectId === projectId).slice(0, 30),
    };
  };
  const clickButton = async (predicate, label) => {
    const button = Array.from(document.querySelectorAll("button")).find(predicate);
    if (!button) throw new Error(`Button not found: ${label}`);
    if (button.disabled) throw new Error(`Button disabled: ${label}`);
    button.click();
    await sleep(800);
  };
  const waitFor = async (predicate, timeoutMs, intervalMs = 1000) => {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeoutMs) {
      last = await predicate();
      if (last.done) return last;
      await sleep(intervalMs);
    }
    return { done: false, timeoutMs, last };
  };
  const projectId = "project_wave04a_benchmark_a_postfix";
  const prompt =
    "Wave 4A Benchmark A packaged run: create a tiny inventory demo in index.html, create package.json with an npm test script, include accessible controls, localStorage persistence in the generated demo only, search/filter behavior, CSV export, README usage notes, and run npm test for validation.";

  const modeSelect = document.querySelector('select[aria-label="Run mode"]');
  if (!modeSelect) throw new Error("Run mode select not found.");
  setNative(modeSelect, "autonomous");
  const permissionSelect = document.querySelector('select[aria-label="Permissions"]');
  if (permissionSelect) setNative(permissionSelect, "approve_for_me");
  const textarea = document.querySelector("textarea");
  if (!textarea) throw new Error("Textarea not found.");
  setNative(textarea, prompt);
  const beforeSend = await snapshot("before-send", projectId);
  await clickButton((button) => button.title === "Send" || button.getAttribute("aria-label") === "Send", "Send");
  const created = await waitFor(async () => {
    const snap = await snapshot("wait-created", projectId);
    return { done: Boolean(snap.run?.run?.payload || snap.run?.payloadStatus === "waiting_approval"), snap };
  }, 30000);
  const afterCreate = created.snap || (await snapshot("after-create-timeout", projectId));
  const approve = Array.from(document.querySelectorAll("button")).find((button) => button.innerText.trim() === "Approve scope");
  if (approve && !approve.disabled) {
    approve.click();
    await sleep(2000);
  }
  const afterApprove = await snapshot("after-approve", projectId);
  const runNext = Array.from(document.querySelectorAll("button")).find((button) => button.innerText.trim() === "Run next leaf");
  if (runNext && !runNext.disabled) {
    runNext.click();
  }
  const runResult = await waitFor(async () => {
    const snap = await snapshot("wait-first-leaf", projectId);
    const run = snap.run;
    const active = run?.activeModelJobCount ?? 0;
    const hasTerminalAfterClaim = (run?.checkpointCount ?? 0) >= 3 || ["blocked", "failed", "completed", "cancelled"].includes(run?.payloadStatus);
    return { done: active === 0 && hasTerminalAfterClaim, snap };
  }, 240000, 3000);
  const afterFirstLeaf = runResult.snap || (await snapshot("after-first-leaf-timeout", projectId));
  return {
    prompt,
    beforeSend,
    afterCreate,
    afterApprove,
    afterFirstLeaf,
    runResultDone: runResult.done,
    runResultTimeoutMs: runResult.timeoutMs,
  };
})()

