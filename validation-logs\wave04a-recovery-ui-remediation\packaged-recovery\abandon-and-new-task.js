(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const setNative = (element, value) => {
    const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const inspect = async () => {
    const projectId = "project_wave04a_recovery_remediation";
    const state = await window.__TAURI_INTERNALS__.invoke("load_project_brain");
    const runs = (state.agentRuns || [])
      .filter((candidate) => candidate.projectId === projectId)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    const buttons = Array.from(document.querySelectorAll("button")).map((button) => ({
      text: button.innerText.trim(),
      title: button.title,
      aria: button.getAttribute("aria-label"),
      disabled: button.disabled,
    }));
    return {
      runs: runs.slice(0, 3).map((run) => ({
        id: run.id,
        status: run.status,
        payloadStatus: run.payload?.status,
        activeModelJobCount: run.payload?.activeModelJobCount,
      })),
      send: buttons.find((button) => button.title === "Send" || button.aria === "Send"),
      abandon: buttons.find((button) => button.text === "Abandon"),
      startNewTask: buttons.find((button) => button.text === "Start new task"),
    };
  };
  const click = async (label) => {
    const button = Array.from(document.querySelectorAll("button")).find(
      (candidate) => candidate.innerText.trim() === label || candidate.title === label || candidate.getAttribute("aria-label") === label,
    );
    if (!button) throw new Error(`Button not found: ${label}`);
    if (button.disabled) throw new Error(`Button disabled: ${label}`);
    button.click();
    await sleep(1500);
  };
  const before = await inspect();
  if (before.abandon && !before.abandon.disabled) {
    await click("Abandon");
  } else if (Array.from(document.querySelectorAll("button")).some((button) => button.innerText.trim() === "Stop" && !button.disabled)) {
    await click("Stop");
  }
  const afterAbandon = await inspect();
  const start = Array.from(document.querySelectorAll("button")).find((button) => button.innerText.trim() === "Start new task");
  if (start && !start.disabled) {
    start.click();
    await sleep(1000);
  }
  const textareas = Array.from(document.querySelectorAll("textarea"));
  const textarea = textareas[textareas.length - 1];
  if (!textarea) throw new Error("Textarea not found after abandon.");
  setNative(textarea, "Wave 4A recovery abandon new task smoke: answer normally without side effects.");
  const afterText = await inspect();
  return { before, afterAbandon, afterText };
})()
