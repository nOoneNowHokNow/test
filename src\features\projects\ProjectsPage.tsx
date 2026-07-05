import { useState } from "react";
import { Database, FolderPlus } from "lucide-react";
import { createProject } from "../../projectBrain";
import type { ProjectBrainState } from "../../types";

type ProjectsPageProps = {
  brain: ProjectBrainState;
  activeProjectId: string;
  onBrainChange: (brain: ProjectBrainState) => void;
  onSelectProject: (projectId: string) => void;
};

export function ProjectsPage({
  brain,
  activeProjectId,
  onBrainChange,
  onSelectProject,
}: ProjectsPageProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [rootPath, setRootPath] = useState("");
  const [formError, setFormError] = useState("");

  function submitProject() {
    setFormError("");
    try {
      const nextBrain = createProject(brain, { name, description, rootPath });
      onBrainChange(nextBrain);
      onSelectProject(nextBrain.projects[0].id);
      setName("");
      setDescription("");
      setRootPath("");
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : "Could not create project.");
    }
  }

  return (
    <section className="content-layout">
      <div className="section-header">
        <div>
          <p className="eyebrow">Project Brain</p>
          <h2>Projects</h2>
        </div>
        <button className="compact-button" type="button" onClick={submitProject}>
          <FolderPlus size={16} />
          New project
        </button>
      </div>
      <div className="project-form">
        <label>
          Project name
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          Root path
          <input
            value={rootPath}
            placeholder="C:\\Users\\ADMIN\\Documents\\cluex"
            onChange={(event) => setRootPath(event.target.value)}
          />
        </label>
        <label>
          Description
          <input value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        {formError && <div className="health-result error">{formError}</div>}
      </div>
      <div className="project-grid">
        {brain.projects.map((project) => (
          <article
            className={activeProjectId === project.id ? "project-card active" : "project-card"}
            key={project.id}
            onClick={() => onSelectProject(project.id)}
          >
            <div className="project-card-header">
              <Database size={18} />
              <span>{project.status}</span>
            </div>
            <h3>{project.name}</h3>
            <p>
              {project.description ||
                "Stored locally. Memory, tasks, files, logs, and outputs attach here."}
            </p>
            <small>{project.rootPath}</small>
          </article>
        ))}
      </div>
    </section>
  );
}
