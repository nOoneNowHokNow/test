import { CheckCircle2, Cpu, SlidersHorizontal } from "lucide-react";
import type { ModelProfilePreset, RuntimePreset } from "../../localAiProfiles";
import type { LocalModelSettings } from "../../types";

type SettingsPresetPanelsProps = {
  runtime: LocalModelSettings["runtime"];
  startupCommand: string;
  runtimePresets: RuntimePreset[];
  modelProfilePresets: ModelProfilePreset[];
  getRuntimeTroubleshooting: (runtime: LocalModelSettings["runtime"]) => string;
  onApplyRuntime: (presetId: RuntimePreset["id"]) => void;
  onApplyModelProfile: (profileId: ModelProfilePreset["id"]) => void;
};

export function SettingsPresetPanels({
  runtime,
  startupCommand,
  runtimePresets,
  modelProfilePresets,
  getRuntimeTroubleshooting,
  onApplyRuntime,
  onApplyModelProfile,
}: SettingsPresetPanelsProps) {
  return (
    <>
      <div className="settings-panel setup-panel">
        <div className="panel-title">
          <Cpu size={17} />
          First-run local AI setup
        </div>
        <p>
          Cluex does not include a model yet. Start one local runtime, apply a preset, then run
          Health check.
        </p>
        <div className="diagnostic-panel">
          <strong>Current runtime guidance</strong>
          <p>{getRuntimeTroubleshooting(runtime)}</p>
          <code>{startupCommand}</code>
        </div>
        <div className="preset-grid">
          {runtimePresets.map((preset) => (
            <article className="preset-card" key={preset.id}>
              <div className="project-card-header">
                <span>{preset.id}</span>
                <strong>local</strong>
              </div>
              <h3>{preset.label}</h3>
              <code>{preset.endpointUrl}</code>
              <p>{preset.setupHint}</p>
              <button
                className="compact-button"
                type="button"
                onClick={() => onApplyRuntime(preset.id)}
              >
                <CheckCircle2 size={16} />
                Apply runtime
              </button>
            </article>
          ))}
        </div>
      </div>
      <div className="settings-panel setup-panel">
        <div className="panel-title">
          <SlidersHorizontal size={17} />
          Low-spec model profiles
        </div>
        <div className="preset-grid">
          {modelProfilePresets.map((preset) => (
            <article className="preset-card" key={preset.id}>
              <div className="project-card-header">
                <span>{preset.id}</span>
                <strong>{preset.contextSize} ctx</strong>
              </div>
              <h3>{preset.label}</h3>
              <code>{preset.modelName}</code>
              <p>{preset.note}</p>
              <small>
                max output {preset.maxOutputTokens}, temperature {preset.temperature}
              </small>
              <button
                className="compact-button"
                type="button"
                onClick={() => onApplyModelProfile(preset.id)}
              >
                <CheckCircle2 size={16} />
                Apply profile
              </button>
            </article>
          ))}
        </div>
      </div>
    </>
  );
}
