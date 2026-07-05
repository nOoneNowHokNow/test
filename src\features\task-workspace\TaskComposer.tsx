import { Paperclip, Send, Square } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import type { VisibleAgentMode } from "../../app/visibleModes";
import type {
  AccessProfileId,
  LocalModelSettings,
  ProjectRecord,
  RuntimeStatus,
} from "../../types";
import { AdvancedRunSettings } from "./AdvancedRunSettings";
import { CompactRunSettings } from "./CompactRunSettings";

type TaskComposerProps = {
  activeMode: VisibleAgentMode;
  activeModeDescription: string;
  activeProject?: ProjectRecord;
  command: string;
  externalEndpointBlocked: boolean;
  isStreaming: boolean;
  roleRoutingSummary: string;
  runtimeStatus: RuntimeStatus;
  settings: LocalModelSettings;
  canSubmit?: boolean;
  runStatusLabel?: string;
  onAccessProfileChange: (profileId: AccessProfileId) => void;
  onCommandChange: (value: string) => void;
  onSelectMode: (mode: VisibleAgentMode) => void;
  onStopStreaming?: () => void;
  onSubmit: () => void;
};

export function TaskComposer({
  activeMode,
  activeModeDescription,
  activeProject,
  command,
  externalEndpointBlocked,
  isStreaming,
  roleRoutingSummary,
  runtimeStatus,
  settings,
  canSubmit,
  runStatusLabel,
  onAccessProfileChange,
  onCommandChange,
  onSelectMode,
  onStopStreaming,
  onSubmit,
}: TaskComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const allowSubmit = Boolean(canSubmit && command.trim() && !isStreaming);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }
    textarea.style.height = "0px";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 220)}px`;
  }, [command]);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!shouldSubmitComposerOnKeyDown(event.key, event.shiftKey)) {
      return;
    }

    event.preventDefault();
    if (allowSubmit) {
      onSubmit();
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }

  function handleStopRequest(event?: MouseEvent<HTMLButtonElement> | PointerEvent<HTMLButtonElement>) {
    event?.preventDefault();
    event?.stopPropagation();
    onStopStreaming?.();
  }

  return (
    <div className="task-composer-card">
      <div className="command-box task-composer-input">
        <button className="icon-button" type="button" aria-label="Attach context" title="Attach context">
          <Paperclip size={20} />
        </button>
        <textarea
          aria-label="Task"
          ref={textareaRef}
          placeholder="Tell Cluex what to do..."
          value={command}
          onChange={(event) => onCommandChange(event.target.value)}
          onKeyDown={handleKeyDown}
          rows={1}
        />
        {isStreaming ? (
          <button
            className="send-button stop-button"
            type="button"
            aria-label="Stop"
            title="Stop"
            onClick={handleStopRequest}
            onMouseDown={handleStopRequest}
            onPointerDown={handleStopRequest}
          >
            <Square size={18} />
          </button>
        ) : (
          <button
            className="send-button"
            type="button"
            aria-label="Send"
            title="Send"
            disabled={!allowSubmit}
            onClick={() => onSubmit()}
          >
            <Send size={19} />
          </button>
        )}
      </div>

      <div className="composer-control-row">
        <CompactRunSettings
          accessProfileId={settings.accessProfileId}
          mode={activeMode}
          onAccessProfileChange={onAccessProfileChange}
          onModeChange={onSelectMode}
        />
      </div>

      <div className="composer-context-line" role="status">
        <span className={`dot ${runtimeStatus.state}`} />
        <span>{runtimeStatus.message}</span>
        {runStatusLabel ? <strong>{runStatusLabel}</strong> : null}
        {externalEndpointBlocked ? <strong>External endpoint blocked</strong> : null}
      </div>

      <AdvancedRunSettings
        activeModeDescription={activeModeDescription}
        activeProject={activeProject}
        roleRoutingSummary={roleRoutingSummary}
        runtimeStatus={runtimeStatus}
        settings={settings}
      />
    </div>
  );
}

export function shouldSubmitComposerOnKeyDown(key: string, shiftKey: boolean): boolean {
  return key === "Enter" && !shiftKey;
}
