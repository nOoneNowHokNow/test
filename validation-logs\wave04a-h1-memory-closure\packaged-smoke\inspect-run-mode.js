(() => {
  const text = document.body.innerText;
  const idx = text.indexOf("Run mode");
  const elements = Array.from(document.querySelectorAll("button, input, label, [role='button'], [data-testid], .segmented-control, .chip, .mode"));
  return {
    textAroundRunMode: idx >= 0 ? text.slice(Math.max(0, idx - 300), idx + 1000) : text.slice(0, 3000),
    elements: elements.map((el, index) => ({
      index,
      tag: el.tagName,
      text: el.innerText || el.textContent || "",
      type: el.getAttribute("type"),
      value: el.getAttribute("value"),
      className: String(el.className || ""),
      title: el.getAttribute("title"),
      aria: el.getAttribute("aria-label"),
      role: el.getAttribute("role"),
      disabled: Boolean(el.disabled),
      html: el.outerHTML.slice(0, 500),
    })),
  };
})()
