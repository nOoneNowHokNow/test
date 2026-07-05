(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const setNative = (element, value) => {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const snapshot = () => {
    const brain = JSON.parse(localStorage.getItem("cluex.projectBrain.v1") || "{}");
    const latestRun = (brain.agentRuns || [])[0] || null;
    return {
      text: document.body.innerText,
      runMode: document.querySelector('select[aria-label="Run mode"]')?.value,
      storageMode: JSON.parse(localStorage.getItem("cluex.projectBrain.storageMode.v1") || "{}"),
      latestRun,
      payload: latestRun?.payload
        ? {
            status: latestRun.payload.status,
            blocker: latestRun.payload.blocker,
            readyQueueLength: latestRun.payload.readyQueue?.length ?? 0,
            checkpointCount: latestRun.payload.checkpoints?.length ?? 0,
            roleProfiles: latestRun.payload.roleProfiles,
            leafStatuses: (latestRun.payload.taskGraph || []).reduce((acc, task) => {
              if (task.type === "leaf") acc[task.status] = (acc[task.status] || 0) + 1;
              return acc;
            }, {}),
            firstLeaves: (latestRun.payload.taskGraph || [])
              .filter((task) => task.type === "leaf")
              .slice(0, 5)
              .map((task) => ({
                title: task.title,
                status: task.status,
                attempt: task.attempt,
                blocker: task.blocker,
                validationResultId: task.validationResultId,
                reviewResultId: task.reviewResultId,
                operationEvidence: task.operationEvidence,
              })),
            checkpoints: latestRun.payload.checkpoints,
          }
        : null,
      toolActions: brain.toolActions || [],
      toolResults: brain.toolResults || [],
    };
  };
  const clickButton = async (predicate, label) => {
    const button = Array.from(document.querySelectorAll("button")).find(predicate);
    if (!button) throw new Error(`Button not found: ${label}`);
    button.click();
    await sleep(700);
  };

  const stop = Array.from(document.querySelectorAll("button")).find((button) => button.title === "Stop" || button.getAttribute("aria-label") === "Stop");
  if (stop) {
    stop.click();
    await sleep(2000);
  }
  const startNew = Array.from(document.querySelectorAll("button")).find((button) => button.innerText.trim() === "Start new task");
  if (startNew) {
    startNew.click();
    await sleep(1000);
  }

  const modeSelect = document.querySelector('select[aria-label="Run mode"]');
  if (!modeSelect) throw new Error("Run mode select not found.");
  setNative(modeSelect, "autonomous");
  const textarea = document.querySelector("textarea");
  if (!textarea) throw new Error("Textarea not found.");
  setNative(
    textarea,
    "Wave 4A H1 packaged Benchmark A: create index.html with an inventory demo heading, create package.json with a test script, and run npm test for validation.",
  );
  await sleep(500);
  const beforeSend = snapshot();
  await clickButton((button) => button.title === "Send" || button.getAttribute("aria-label") === "Send", "Send");
  await sleep(15000);
  const afterCreate = snapshot();
  const approve = Array.from(document.querySelectorAll("button")).find((button) => button.innerText.trim() === "Approve scope");
  if (approve && !approve.disabled) {
    approve.click();
    await sleep(2000);
  }
  const afterApprove = snapshot();
  const runNext = Array.from(document.querySelectorAll("button")).find((button) => button.innerText.trim() === "Run next leaf");
  if (runNext && !runNext.disabled) {
    runNext.click();
    await sleep(120000);
  }
  const afterRun = snapshot();
  return { beforeSend, afterCreate, afterApprove, afterRun };
})()
