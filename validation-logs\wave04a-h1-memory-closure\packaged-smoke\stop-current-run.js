(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const snapshot = () => {
    const brain = JSON.parse(localStorage.getItem("cluex.projectBrain.v1") || "{}");
    return {
      text: document.body.innerText,
      run: brain.agentRuns?.[0] ?? null,
      toolActions: brain.toolActions ?? [],
      toolResults: brain.toolResults ?? [],
    };
  };
  const before = snapshot();
  const stop = Array.from(document.querySelectorAll("button")).find(
    (button) => button.title === "Stop" || button.getAttribute("aria-label") === "Stop" || button.innerText.trim() === "Stop",
  );
  if (stop && !stop.disabled) {
    stop.click();
    await sleep(3000);
  }
  const after = snapshot();
  return { before, stopClicked: Boolean(stop && !stop.disabled), after };
})()
