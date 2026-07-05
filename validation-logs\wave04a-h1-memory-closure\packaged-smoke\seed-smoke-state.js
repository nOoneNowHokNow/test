(() => {
  const now = new Date().toISOString();
  const projectRoot = "C:\\Users\\ADMIN\\Documents\\cluex-wave04a-h1-smoke";
  const projectId = "project_wave04a_h1_smoke";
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
    projects: [
      {
        id: projectId,
        name: "Wave 4A H1 Memory Smoke",
        description: "Packaged H1 smoke project",
        rootPath: projectRoot,
        status: "coding",
        createdAt: now,
        updatedAt: now,
      },
    ],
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
  localStorage.setItem("cluex.localModelSettings.v1", JSON.stringify(settings));
  localStorage.setItem("cluex.projectBrain.v1", JSON.stringify(brain));
  localStorage.setItem("cluex.projectBrain.storageMode.v1", JSON.stringify({ mode: "localStorage", updatedAt: now }));
  location.reload();
  return { seeded: true, projectRoot, projectId, now };
})();
