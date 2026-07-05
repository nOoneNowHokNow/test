(async () => {
  const projectId = "project_wave04a_recovery_remediation";
  const prompt =
    "Benchmark A: create a tiny inventory demo in index.html, create package.json with an npm test script, include accessible controls, localStorage persistence in the generated demo only, search/filter behavior, CSV export, README usage notes, and run npm test for validation.";
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const invoke = window.__TAURI_INTERNALS__.invoke;
  const setNative = (element, value) => {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const latestRun = async () => {
    const state = await invoke("load_project_brain");
    const run = (state.agentRuns || [])
      .filter((candidate) => candidate.projectId === projectId)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
    const payload = run?.payload;
    return {
      id: run?.id,
      status: run?.status,
      summary: run?.summary,
      payloadStatus: payload?.status,
      blocker: payload?.blocker,
      activeModelJobCount: payload?.activeModelJobCount,
      readyQueueLength: payload?.readyQueue?.length ?? 0,
      leaves: payload?.taskGraph?.filter((task) => task.type === "leaf").map((task) => ({
        id: task.id,
        status: task.status,
        title: task.title,
        blocker: task.blocker,
      })) ?? [],
      graphVersion: payload?.graphVersion,
      toolActions: (state.toolActions || []).filter((action) => action.projectId === projectId && action.runId === run?.id).length,
      toolResults: (state.toolResults || []).filter((result) => result.projectId === projectId && result.runId === run?.id).length,
    };
  };
  const memory = async () => {
    const sample = await invoke("system_resource_snapshot");
    return Math.round(sample.availableMemoryBytes / 1024 / 1024);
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

  const startNew = Array.from(document.querySelectorAll("button")).find((button) => button.innerText.trim() === "Start new task");
  if (startNew && !startNew.disabled) {
    startNew.click();
    await sleep(1000);
  }
  const modeSelect = document.querySelector('select[aria-label="Run mode"]');
  if (modeSelect) setNative(modeSelect, "autonomous");
  const permissionSelect = document.querySelector('select[aria-label="Permissions"]');
  if (permissionSelect) setNative(permissionSelect, "approve_for_me");
  const textarea = Array.from(document.querySelectorAll("textarea")).at(-1);
  if (!textarea) throw new Error("Textarea not found.");
  setNative(textarea, prompt);
  const beforeSend = { run: await latestRun(), freeMb: await memory() };
  await click("Send");
  const created = await waitFor(async () => {
    const run = await latestRun();
    return { done: run.payloadStatus === "waiting_approval", run };
  }, 30000);
  await click("Approve scope");
  const afterApprove = { run: await latestRun(), freeMb: await memory() };
  const leafAttempts = [];
  for (let index = 0; index < 8; index += 1) {
    const before = { run: await latestRun(), freeMb: await memory() };
    if (["blocked", "failed", "cancelled", "interrupted"].includes(before.run.payloadStatus)) {
      leafAttempts.push({ index, before, skipped: "terminal_or_recovery_state" });
      break;
    }
    if ((before.run.readyQueueLength ?? 0) === 0 && before.run.payloadStatus !== "queued" && before.run.payloadStatus !== "completed_with_limitations") {
      leafAttempts.push({ index, before, skipped: "no_ready_leaf" });
      break;
    }
    await click("Run next leaf");
    const finished = await waitFor(async () => {
      const run = await latestRun();
      return {
        done:
          (run.activeModelJobCount ?? 0) === 0 &&
          run.payloadStatus !== "running",
        run,
      };
    }, 240000);
    const after = finished.run || finished.last?.run || (await latestRun());
    leafAttempts.push({ index, before, after, timedOut: finished.timedOut, freeMb: await memory() });
    if (finished.timedOut || ["blocked", "failed", "cancelled", "interrupted"].includes(after.payloadStatus)) {
      break;
    }
  }
  return {
    beforeSend,
    created: created.run || created.last?.run,
    afterApprove,
    final: await latestRun(),
    leafAttempts,
    bodyText: document.body.innerText.slice(0, 8000),
  };
})()
