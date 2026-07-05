(async () => {
  const now = new Date().toISOString();
  const rootBase = "C:\\Users\\ADMIN\\Documents";
  const projects = [
    {
      id: "project_wave04a_benchmark_a",
      name: "Wave 4A Benchmark A",
      description: "Final packaged Benchmark A controlled project",
      rootPath: `${rootBase}\\cluex-wave04a-benchmark-a-final`,
      status: "coding",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "project_wave04a_medium",
      name: "Wave 4A Medium Task",
      description: "Final packaged medium task controlled project",
      rootPath: `${rootBase}\\cluex-wave04a-medium-final`,
      status: "coding",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "project_wave04a_survival",
      name: "Wave 4A Survival Shooter",
      description: "Final packaged survival-shooter comparison project",
      rootPath: `${rootBase}\\cluex-wave04a-survival-final`,
      status: "coding",
      createdAt: now,
      updatedAt: now,
    },
  ];
  const settings = {
    runtime: "ollama",
    endpointUrl: "http://127.0.0.1:11434",
    modelName: "qwen2.5:1.5b",
    roleModelNames: {
      router: "qwen2.5:1.5b",
      requirement_reasoner: "qwen2.5:1.5b",
      planner: "qwen2.5:1.5b",
      coder: "qwen2.5:1.5b",
      test_analyzer: "qwen2.5:1.5b",
      reviewer: "qwen2.5:1.5b",
      summary: "qwen2.5:1.5b",
    },
    qualityPipelineEnabled: true,
    contextSize: 4096,
    temperature: 0.1,
    maxOutputTokens: 1024,
    allowExternalEndpoint: false,
    accessProfileId: "approve_for_me",
    roleProfiles: ["chat", "planner", "coder", "reviewer"].map((roleId) => ({
      roleId,
      providerId: "ollama",
      endpointUrl: "http://127.0.0.1:11434",
      modelId: "qwen2.5:1.5b",
      enabled: true,
      contextLimit: 4096,
      outputLimit: 1024,
      temperature: 0.1,
      firstTokenTimeoutMs: 30000,
      totalTimeoutMs: 180000,
      maxAttempts: 1,
      memoryClass: "small",
      lastHealthState: "unknown",
      updatedAt: now,
    })),
  };
  const brain = {
    projects,
    conversations: [],
    messages: [],
    tasks: [],
    activityEvents: [],
    toolActions: [],
    toolResults: [],
    agentLoopRuns: [],
    agentRuns: [],
    runAuditEvents: [],
    fileChangeProposals: [],
    validationResults: [],
    modelArtifacts: [],
    automationDefinitions: [],
    agentJobs: [],
    roleEvaluations: [],
  };
  for (const project of projects) {
    await window.__TAURI_INTERNALS__.invoke("create_project_directory", { projectRoot: project.rootPath });
  }
  localStorage.setItem("cluex.localModelSettings.v1", JSON.stringify(settings));
  localStorage.setItem("cluex.projectBrain.v1", JSON.stringify(brain));
  await window.__TAURI_INTERNALS__.invoke("init_project_brain_storage");
  const exportResult = await window.__TAURI_INTERNALS__.invoke("export_project_brain_to_sqlite", { snapshot: brain });
  localStorage.setItem("cluex.projectBrain.storageMode.v1", JSON.stringify({ mode: "sqlite", updatedAt: now }));
  location.reload();
  return { seeded: true, settings, projects, exportResult };
})()
