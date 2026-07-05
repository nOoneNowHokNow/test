import { CheckCircle2, XCircle } from "lucide-react";
import type { ToolActionProposal } from "../../types";
import { createApprovalCardModel } from "./taskRunState";

type TaskApprovalCardProps = {
  action: ToolActionProposal;
  onApprove: (action: ToolActionProposal) => void;
  onDeny: (action: ToolActionProposal) => void;
};

export function TaskApprovalCard({ action, onApprove, onDeny }: TaskApprovalCardProps) {
  const model = createApprovalCardModel(action);

  return (
    <article className={`approval-card ${action.permissionRisk ?? "medium"}`}>
      <div>
        <span>Approval needed</span>
        <strong>{model.title}</strong>
      </div>
      <p>{model.reason}</p>
      {model.fileList.length > 0 ? (
        <div className="approval-files">
          <span>Files</span>
          <ul>
            {model.fileList.map((file) => (
              <li key={file}>
                <code>{file}</code>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="approval-meta">
        <span>Risk: {model.risk}</span>
        <code>{model.detailLabel}</code>
      </div>
      {action.type === "write_file" ? <p>{model.actionLabel}</p> : null}
      {action.type === "write_file" ? (
        <details>
          <summary>View diff</summary>
          <pre>{action.contentPreview || "No proposed content available."}</pre>
        </details>
      ) : null}
      {action.type === "run_command" && action.command ? (
        <details>
          <summary>View command</summary>
          <pre>{action.command}</pre>
        </details>
      ) : null}
      <div className="button-row">
        <button className="compact-button" type="button" onClick={() => onApprove(action)}>
          <CheckCircle2 size={16} />
          Approve
        </button>
        <button className="compact-button" type="button" onClick={() => onDeny(action)}>
          <XCircle size={16} />
          Deny
        </button>
      </div>
      <details>
        <summary>View details</summary>
        <div className="approval-details">
          <p>{action.validationMessage}</p>
          {action.permissionReasons?.length ? (
            <ul>
              {action.permissionReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </details>
    </article>
  );
}
