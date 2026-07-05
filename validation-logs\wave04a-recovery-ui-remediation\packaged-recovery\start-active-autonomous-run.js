(async () => {
  const projectId = "project_wave04a_recovery_remediation";
  const prompt =
    "Wave 4A recovery packaged scenario: create a tiny HTML inventory demo and propose validation, but do not claim execution.";
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const setNative = (element, value) => {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const load = async () => invoke("load_project_brain");
  const latestRun = (state) =>
    (state.agentRuns || []).filter((run) => run.projectId === projectId).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0] ||
    null;
  const snapshot = async (label) => {
    const state = await load();
    const run = latestRun(state);
    const memory = await invoke("system_resource_snapshot");
    const payload = run?.payload;
    return {
      label,
      memoryFreeMb: Math.round(memory.availableMemoryBytes / 1024 / 1024),
      run: run
        ? {
            id: run.id,
            status: run.status,
            summary: run.summary,
            payloadStatus: payload?.status,
            activeModelJobCount: payload?.activeModelJobCount,
            readyQueueLength: payload?.readyQueue?.length ?? null,
            runningLeaves: payload?.taskGraph?.filter((task) => task.status === "running").map((task) => task.id) ?? [],
            interruptedLeaves: payload?.taskGraph?.filter((task) => task.status === "interrupted").map((task) => task.id) ?? [],
            latestLedger: payload?.modelCallLedger?.slice(-3) ?? [],
            graphVersion: payload?.graphVersion,
          }
        : null,
      buttons: Array.from(document.querySelectorAll("button"))
        .map((button) => ({ text: button.innerText.trim(), title: button.title, aria: button.getAttribute("aria-label"), disabled: button.disabled }))
        .filter((button) => ["Send", "Approve scope", "Run next leaf", "Pause", "Resume", "Stop", "Abandon", "Review"].includes(button.text || button.title || button.aria || "")),
      text: document.body.innerText.slice(0, 5000),
    };
  };
  const waitFor = async (predicate, timeoutMs) => {
    const started = Date.now();
    let last;
    while (Date.now() - started < timeoutMs) {
      last = await predicate();
      if (last.done) return { ...last, timedOut: false };
      await sleep(1000);
    }
    return { done: false, timedOut: true, last };
  };
  const click = async (label) => {
    const button = Array.from(document.querySelectorAll("button")).find(
      (candidate) => candidate.innerText.trim() === label || candidate.title === label || candidate.getAttribute("aria-label") === label,
    );
    if (!button) throw new Error(`Button not found: ${label}`);
    if (button.disabled) throw new Error(`Button disabled: ${label}`);
    button.click();
    await sleep(1000);
  };

  const modeSelect = document.querySelector('select[aria-label="Run mode"]');
  if (modeSelect) setNative(modeSelect, "autonomous");
  const permissionSelect = document.querySelector('select[aria-label="Permissions"]');
  if (permissionSelect) setNative(permissionSelect, "approve_for_me");
  const textareas = Array.from(document.querySelectorAll("textarea"));
  const textarea = textareas[textareas.length - 1];
  if (!textarea) throw new Error("Textarea not found.");
  setNative(textarea, prompt);
  const beforeSend = await snapshot("before-send");
  await click("Send");
  const created = await waitFor(async () => {
    const snap = await snapshot("wait-created");
    return { done: snap.run?.payloadStatus === "waiting_approval", snap };
  }, 30000);
  const afterCreate = created.snap || created.last?.snap || (await snapshot("after-create-timeout"));
  await click("Approve scope");
  const afterApprove = await snapshot("after-approve");
  await click("Run next leaf");
  const active = await waitFor(async () => {
    const snap = await snapshot("wait-active-model-job");
    return { done: snap.run?.payloadStatus === "running" && snap.run?.activeModelJobCount === 1, snap };
  }, 45000);
  return {
    beforeSend,
    afterCreate,
    afterApprove,
    active: active.snap || active.last?.snap || (await snapshot("after-active-timeout")),
    activeTimedOut: active.timedOut,
  };
})()
