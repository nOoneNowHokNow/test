import { CheckCircle2, MonitorCog, Play, RefreshCw } from "lucide-react";
import type { LocalAiDiagnostic } from "../../localAiDiagnostics";
import type { OllamaModelMetadata } from "../../ollamaProvider";
import type { LocalModelSettings, RuntimeStatus } from "../../types";

type LocalModelEndpointPanelProps = {
  draft: LocalModelSettings;
  runtimeStatus: RuntimeStatus;
  healthResult: string;
  backendResult: string;
  diagnostic: LocalAiDiagnostic | null;
  endpointIsLocal: boolean;
  isChecking: boolean;
  isModelTesting: boolean;
  modelList: OllamaModelMetadata[];
  modelListMessage: string;
  selectedModelTestResult: string;
  onUpdateDraft: <K extends keyof LocalModelSettings>(
    key: K,
    value: LocalModelSettings[K],
  ) => void;
  onSaveDraft: () => void;
  onRunHealthCheck: () => void;
  onRunBackendStatusCheck: () => void;
  onRefreshModels: () => void;
  onRunSelectedModelTest: () => void;
};

export function LocalModelEndpointPanel({
  draft,
  runtimeStatus,
  healthResult,
  backendResult,
  diagnostic,
  endpointIsLocal,
  isChecking,
  isModelTesting,
  modelList,
  modelListMessage,
  selectedModelTestResult,
  onRefreshModels,
  onUpdateDraft,
  onSaveDraft,
  onRunHealthCheck,
  onRunBackendStatusCheck,
  onRunSelectedModelTest,
}: LocalModelEndpointPanelProps) {
  const installedModelOptions = modelList.filter((model) => model.id !== draft.modelName);

  return (
    <div className="settings-panel">
      <div className="panel-title">
        <MonitorCog size={17} />
        Local model endpoint
      </div>
      <label>
        Runtime
        <select
          value={draft.runtime}
          onChange={(event) =>
            onUpdateDraft("runtime", event.target.value as LocalModelSettings["runtime"])
          }
        >
          <option value="openai-compatible">OpenAI-compatible local endpoint</option>
          <option value="ollama">Ollama</option>
          <option value="lm-studio">LM Studio</option>
          <option value="llama-cpp">llama.cpp server</option>
        </select>
      </label>
      <label>
        Endpoint URL
        <input
          value={draft.endpointUrl}
          onChange={(event) => onUpdateDraft("endpointUrl", event.target.value)}
        />
      </label>
      {!endpointIsLocal && (
        <div className="warning-box">
          This endpoint is not localhost. Cluex blocks external endpoints by default to protect
          prompts, code, files, and logs.
        </div>
      )}
      <label>
        Model name
        <input
          value={draft.modelName}
          onChange={(event) => onUpdateDraft("modelName", event.target.value)}
        />
      </label>
      {draft.runtime === "ollama" && (
        <div className="settings-inline-panel">
          <div className="panel-title compact-title">
            <MonitorCog size={15} />
            Ollama production path
          </div>
          <label>
            Installed model
            <select
              value={draft.modelName}
              onChange={(event) => onUpdateDraft("modelName", event.target.value)}
            >
              <option value={draft.modelName}>{draft.modelName || "No model selected"}</option>
              {installedModelOptions.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.id}
                </option>
              ))}
            </select>
          </label>
          <div className="button-row">
            <button
              className="compact-button"
              type="button"
              disabled={isChecking}
              onClick={onRefreshModels}
            >
              <RefreshCw size={16} />
              Refresh connection
            </button>
            <button
              className="compact-button"
              type="button"
              disabled={isModelTesting || !draft.modelName.trim()}
              onClick={onRunSelectedModelTest}
            >
              <Play size={16} />
              {isModelTesting ? "Testing..." : "Test selected model"}
            </button>
          </div>
          {modelListMessage && <div className="health-result warning">{modelListMessage}</div>}
          {selectedModelTestResult && (
            <div className="health-result ready">{selectedModelTestResult}</div>
          )}
        </div>
      )}
      <details className="composer-details">
        <summary>Advanced local role models</summary>
        <div className="two-col">
          {([
            ["router", "Router"],
            ["requirement_reasoner", "Requirement reasoner"],
            ["planner", "Planner"],
            ["coder", "Coder"],
            ["test_analyzer", "Test analyzer"],
            ["reviewer", "Reviewer"],
            ["summary", "Summary"],
          ] as const).map(([role, label]) => (
            <label key={role}>
              {label}
              <input
                value={draft.roleModelNames?.[role] ?? ""}
                onChange={(event) =>
                  onUpdateDraft("roleModelNames", {
                    ...draft.roleModelNames,
                    [role]: event.target.value,
                  })
                }
              />
            </label>
          ))}
        </div>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={draft.qualityPipelineEnabled !== false}
            onChange={(event) => onUpdateDraft("qualityPipelineEnabled", event.target.checked)}
          />
          Enable Quality role pipeline
        </label>
      </details>
      <div className="two-col">
        <label>
          Context size
          <input
            inputMode="numeric"
            value={draft.contextSize}
            onChange={(event) => onUpdateDraft("contextSize", Number(event.target.value))}
          />
        </label>
        <label>
          Temperature
          <input
            inputMode="decimal"
            value={draft.temperature}
            onChange={(event) => onUpdateDraft("temperature", Number(event.target.value))}
          />
        </label>
      </div>
      <label>
        Max output tokens
        <input
          inputMode="numeric"
          value={draft.maxOutputTokens}
          onChange={(event) => onUpdateDraft("maxOutputTokens", Number(event.target.value))}
        />
      </label>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={draft.allowExternalEndpoint}
          onChange={(event) => onUpdateDraft("allowExternalEndpoint", event.target.checked)}
        />
        Allow non-local endpoint for this profile
      </label>
      <div className="button-row">
        <button className="compact-button" type="button" onClick={onSaveDraft}>
          <CheckCircle2 size={16} />
          Save settings
        </button>
        <button
          className="compact-button"
          type="button"
          disabled={isChecking}
          onClick={onRunHealthCheck}
        >
          <Play size={16} />
          {isChecking ? "Checking..." : "Health check"}
        </button>
        <button className="compact-button" type="button" onClick={onRunBackendStatusCheck}>
          <MonitorCog size={16} />
          Backend status
        </button>
      </div>
      {(healthResult || runtimeStatus.message) && (
        <div className={`health-result ${runtimeStatus.state}`}>
          {healthResult || runtimeStatus.message}
        </div>
      )}
      {backendResult && <div className="health-result ready">{backendResult}</div>}
      {diagnostic && (
        <div className="diagnostic-panel">
          <strong>{diagnostic.title}</strong>
          <p>{diagnostic.detail}</p>
          <div className="warning-box">{diagnostic.nextStep}</div>
        </div>
      )}
    </div>
  );
}
