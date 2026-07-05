(async () => {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  const brain = await invoke("load_project_brain", { projectId: "project_wave04a_benchmark_a" });
  const describe = (value) => {
    if (Array.isArray(value)) return { type: "array", length: value.length, sampleKeys: value[0] ? Object.keys(value[0]) : [] };
    if (value && typeof value === "object") return { type: "object", keys: Object.keys(value).slice(0, 50) };
    return { type: typeof value, value };
  };
  return {
    rootKeys: Object.keys(brain),
    rootDescription: Object.fromEntries(Object.keys(brain).map((key) => [key, describe(brain[key])])),
  };
})()
