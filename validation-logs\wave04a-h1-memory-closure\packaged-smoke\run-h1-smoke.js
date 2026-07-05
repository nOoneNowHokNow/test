(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const snapshot = () => {
    const brain = JSON.parse(localStorage.getItem("cluex.projectBrain.v1") || "{}");
    const latestRun = (brain.agentRuns || [])[0] || null;
    return {
      text: document.body.innerText,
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
              .slice(0, 4)
              .map((task) => ({
                title: task.title,
                status: task.status,
                attempt: task.attempt,
                blocker: task.blocker,
                validationResultId: task.validationResultId,
                operationEvidence: task.operationEvidence,
              })),
            checkpoints: latestRun.payload.checkpoints,
          }
        : null,
      toolActions: brain.toolActions || [],
      toolResults: brain.toolResults || [],
      buttons: Array.from(document.querySelectorAll("button")).map((button, index) => ({
        index,
        text: button.innerText,
        title: button.title,
        aria: button.getAttribute("aria-label"),
        disabled: button.disabled,
      })),
    };
  };
  const clickByText = async (text) => {
    const candidates = Array.from(document.querySelectorAll("button, [role='button']"));
    const button = candidates.find((item) => (item.innerText || item.textContent || "").trim() === text);
    if (!button) throw new Error(`Button not found: ${text}`);
    button.click();
    await sleep(500);
  };
  const clickContaining = async (text) => {
    const candidates = Array.from(document.querySelectorAll("button, [role='button'], label"));
    const button = candidates.find((item) => (item.innerText || item.textContent || "").includes(text));
    if (!button) throw new Error(`Clickable text not found: ${text}`);
    button.click();
    await sleep(500);
  };
  const setTextarea = async (value) => {
    const textarea = document.querySelector("textarea");
    if (!textarea) throw new Error("Textarea not found.");
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    setter.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(300);
  };

  await clickContaining("Autonomous Task");
  await setTextarea(
    "Wave 4A H1 packaged Benchmark A: create index.html with an inventory demo heading, create package.json with a test script, and run npm test for validation.",
  );
  const beforeSend = snapshot();
  const sendButton = Array.from(document.querySelectorAll("button")).reverse().find((button) => !button.disabled);
  if (!sendButton) throw new Error("No enabled send button found.");
  sendButton.click();
  await sleep(12000);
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
    await sleep(90000);
  }
  const afterRun = snapshot();
  return { beforeSend, afterCreate, afterApprove, afterRun };
})()
