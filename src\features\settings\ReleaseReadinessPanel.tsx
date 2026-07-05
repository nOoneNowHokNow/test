import { CheckCircle2, Shield } from "lucide-react";
import {
  getReleaseReadinessSummary,
  releaseKnownLimitations,
  releaseReadinessChecklist,
  releaseValidationMatrix,
} from "../../releaseReadiness";

export function ReleaseReadinessPanel() {
  const releaseReadiness = getReleaseReadinessSummary();

  return (
    <div className="settings-panel setup-panel">
      <div className="panel-title">
        <Shield size={17} />
        Release readiness
      </div>
      <div className={releaseReadiness.releasable ? "health-result ready" : "health-result warning"}>
        {releaseReadiness.ready} ready, {releaseReadiness.manualCheck} manual checks,{" "}
        {releaseReadiness.blocked} blocked out of {releaseReadiness.total}.
      </div>
      <div className="release-grid">
        <div>
          <strong>Checklist</strong>
          <ul className="check-list">
            {releaseReadinessChecklist.map((item) => (
              <li key={item.id}>
                <CheckCircle2 size={16} />
                <span>
                  {item.status}: {item.label}. {item.check}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <strong>Known limitations</strong>
          <div className="tool-action-list">
            {releaseKnownLimitations.map((item) => (
              <article className="tool-action" key={item.area}>
                <div className="project-card-header">
                  <span>{item.area}</span>
                  <strong>known</strong>
                </div>
                <p>{item.limitation}</p>
                <div className="warning-box">{item.nextStep}</div>
              </article>
            ))}
          </div>
        </div>
      </div>
      <div className="sqlite-preview">
        {releaseValidationMatrix.map((row) => (
          <div className="sqlite-preview-group" key={row.feature}>
            <strong>{row.feature}</strong>
            <div className="sqlite-preview-row">
              <span>Browser preview</span>
              <small>{row.browserPreview}</small>
            </div>
            <div className="sqlite-preview-row">
              <span>Desktop app</span>
              <small>{row.desktopApp}</small>
            </div>
            <div className="sqlite-preview-row">
              <span>Validation</span>
              <small>{row.validation}</small>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
