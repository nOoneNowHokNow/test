(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const button = Array.from(document.querySelectorAll("button")).find(
    (candidate) => candidate.innerText.trim() === "Start new task",
  );
  if (!button) {
    return { clicked: false, reason: "button_not_found", text: document.body.innerText.slice(0, 2000) };
  }
  if (button.disabled) {
    return { clicked: false, reason: "button_disabled", text: document.body.innerText.slice(0, 2000) };
  }
  button.click();
  await sleep(1000);
  const send = Array.from(document.querySelectorAll("button")).find(
    (candidate) => candidate.title === "Send" || candidate.getAttribute("aria-label") === "Send",
  );
  return {
    clicked: true,
    sendDisabled: send?.disabled ?? null,
    text: document.body.innerText.slice(0, 2000),
  };
})()
