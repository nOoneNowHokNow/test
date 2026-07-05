import { FolderPlus, Search, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { projectTemplates } from "../../projectTemplates";
import type { ProjectRecord, ProjectTemplateId } from "../../types";

type ProjectDraft = {
  description: string;
  name: string;
  rootPath: string;
  templateId: ProjectTemplateId;
};

type ProjectLocationMode = "managed" | "selected" | "existing";

type ProjectContextBarProps = {
  activeProject?: ProjectRecord;
  createMessage: string;
  isCreatingDisabled?: boolean;
  onCreateProject: (draft: ProjectDraft) => void | Promise<void>;
  onRemoveProject?: (projectId: string) => void;
  onArchiveProject?: (projectId: string) => void;
  onRestoreProject?: (projectId: string) => void;
  onSelectProject: (projectId: string) => void;
  projects: ProjectRecord[];
};

export function ProjectContextBar({
  activeProject,
  createMessage,
  isCreatingDisabled,
  onCreateProject,
  onRemoveProject,
  onArchiveProject,
  onRestoreProject,
  onSelectProject,
  projects,
}: ProjectContextBarProps) {
  const isSubmittingRef = useRef(false);
  const [isCreating, setIsCreating] = useState(projects.length === 0);
  const [locationMode, setLocationMode] = useState<ProjectLocationMode>("managed");
  const [projectFilter, setProjectFilter] = useState("");
  const [draft, setDraft] = useState<ProjectDraft>({
    description: "",
    name: "",
    rootPath: "",
    templateId: "empty",
  });

  const filteredProjects = useMemo(
    () =>
      projectFilter.trim()
        ? projects.filter(
            (p) =>
              p.name.toLowerCase().includes(projectFilter.toLowerCase()) ||
              p.rootPath.toLowerCase().includes(projectFilter.toLowerCase()),
          )
        : projects,
    [projects, projectFilter],
  );

  function updateDraft<K extends keyof ProjectDraft>(key: K, value: ProjectDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function submitDraft() {
    if (isSubmittingRef.current || isCreatingDisabled) {
      return;
    }

    const name = draft.name.trim();
    const rootPath =
      locationMode === "managed"
        ? `C:\\Users\\ADMIN\\Documents\\Cluex Projects\\${slugProjectName(name)}`
        : draft.rootPath.trim();
    isSubmittingRef.current = true;
    try {
      await onCreateProject({ ...draft, name, rootPath });
    } finally {
      isSubmittingRef.current = false;
    }
  }

  return (
    <section className="project-context-bar" aria-label="Project context">
      <div className="project-context-main">
        <div className="project-context-summary">
          <span>Project</span>
          <strong>{activeProject?.name ?? "Select or create a project"}</strong>
          <small>{activeProject?.rootPath ?? "No active project yet."}</small>
        </div>

        <div className="project-search-row">
          <Search size={14} />
          <input
            aria-label="Filter projects"
            className="project-filter-input"
            placeholder="Filter projects..."
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
          />
        </div>

        <select
          aria-label="Project"
          value={activeProject?.id ?? ""}
          onChange={(event) => onSelectProject(event.target.value)}
        >
          <option value="" disabled>
            Select project
          </option>
          {filteredProjects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name} {project.archivedAt ? "(archived)" : ""}
            </option>
          ))}
        </select>

        <button className="compact-button" type="button" onClick={() => setIsCreating((open) => !open)}>
          <FolderPlus size={16} />
          {isCreating ? "Close project form" : "New project"}
        </button>
      </div>

      <div className="project-context-actions">
        {activeProject && onArchiveProject && !activeProject.archivedAt ? (
          <button
            className="compact-button"
            type="button"
            onClick={() => onArchiveProject(activeProject.id)}
          >
            Archive
          </button>
        ) : null}
        {activeProject && onRestoreProject && activeProject.archivedAt ? (
          <button
            className="compact-button"
            type="button"
            onClick={() => onRestoreProject(activeProject.id)}
          >
            Restore
          </button>
        ) : null}
        {activeProject && onRemoveProject && projects.length > 1 ? (
          <button
            className="compact-button danger"
            type="button"
            onClick={() => onRemoveProject(activeProject.id)}
            title="Remove from Cluex"
          >
            <X size={14} />
            Remove
          </button>
        ) : null}
      </div>

      {!activeProject && !isCreating ? (
        <p>Select or create a project to start.</p>
      ) : null}

      {isCreating ? (
        <div className="inline-project-form">
          <label>
            Project location
            <select
              value={locationMode}
              onChange={(event) => setLocationMode(event.target.value as ProjectLocationMode)}
            >
              <option value="managed">Create managed project</option>
              <option value="selected">Create project in selected folder</option>
              <option value="existing">Open existing folder</option>
            </select>
          </label>
          <label>
            Project name
            <input
              value={draft.name}
              placeholder="Cluex MVP"
              onChange={(event) => updateDraft("name", event.target.value)}
            />
          </label>
          {locationMode === "managed" ? (
            <div className="health-result ready">
              Cluex will create this under C:\Users\ADMIN\Documents\Cluex Projects.
            </div>
          ) : (
            <label>
              {locationMode === "existing" ? "Existing project folder path" : "Parent/project folder path"}
              <input
                value={draft.rootPath}
                placeholder="C:\\Users\\ADMIN\\Documents\\my-new-app"
                onChange={(event) => updateDraft("rootPath", event.target.value)}
              />
            </label>
          )}
          <label>
            Template
            <select
              value={draft.templateId}
              onChange={(event) => updateDraft("templateId", event.target.value as ProjectTemplateId)}
            >
              {projectTemplates.map((template) => (
                <option disabled={template.disabled} key={template.id} value={template.id}>
                  {template.label}
                  {template.disabled ? " (planned)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Description
            <input
              value={draft.description}
              placeholder="Local-first coding workspace"
              onChange={(event) => updateDraft("description", event.target.value)}
            />
          </label>
          <button
            className="compact-button"
            type="button"
            disabled={isCreatingDisabled || !draft.name.trim() || (locationMode !== "managed" && !draft.rootPath.trim())}
            onClick={submitDraft}
          >
            {locationMode === "existing" ? "Open folder" : "Create project"}
          </button>
          {createMessage ? <div className="health-result warning">{createMessage}</div> : null}
        </div>
      ) : null}
    </section>
  );
}

function slugProjectName(name: string): string {
  const slug = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || `cluex-project-${Date.now().toString(36)}`;
}
