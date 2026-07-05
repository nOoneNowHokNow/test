import { useState } from "react";
import { ClipboardList, Plus } from "lucide-react";
import { createTask, taskStatuses, updateTaskStatus } from "../../projectBrain";
import type { CluexTask, ProjectBrainState, ProjectRecord, TaskStatus } from "../../types";

type TaskBoardPageProps = {
  brain: ProjectBrainState;
  activeProject?: ProjectRecord;
  onBrainChange: (brain: ProjectBrainState) => void;
};

export function TaskBoardPage({ brain, activeProject, onBrainChange }: TaskBoardPageProps) {
  const [taskTitle, setTaskTitle] = useState("");
  const [taskError, setTaskError] = useState("");
  const tasks = activeProject
    ? brain.tasks.filter((task) => task.projectId === activeProject.id)
    : [];

  function submitTask() {
    if (!activeProject) {
      setTaskError("Create or select a project first.");
      return;
    }

    setTaskError("");
    try {
      onBrainChange(createTask(brain, { projectId: activeProject.id, title: taskTitle }));
      setTaskTitle("");
    } catch (caught) {
      setTaskError(caught instanceof Error ? caught.message : "Could not create task.");
    }
  }

  return (
    <>
      <section className="task-composer">
        <label>
          New task for {activeProject?.name ?? "no project"}
          <input value={taskTitle} onChange={(event) => setTaskTitle(event.target.value)} />
        </label>
        <button className="compact-button" type="button" onClick={submitTask}>
          <Plus size={16} />
          Add task
        </button>
        {taskError && <div className="health-result error">{taskError}</div>}
      </section>
      <section className="board">
        {taskStatuses.map((column) => {
          const columnTasks = tasks.filter((task) => task.status === column.id);
          return (
            <div className="board-column" key={column.id}>
              <div className="board-heading">
                <ClipboardList size={17} />
                <span>{column.label}</span>
              </div>
              {columnTasks.length === 0 ? <p className="empty-column">No tasks</p> : null}
              {columnTasks.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  onMove={(status) => onBrainChange(updateTaskStatus(brain, task.id, status))}
                />
              ))}
            </div>
          );
        })}
      </section>
    </>
  );
}

function TaskCard({ task, onMove }: { task: CluexTask; onMove: (status: TaskStatus) => void }) {
  return (
    <div className="task-card">
      <span>{task.title}</span>
      <small>{task.description || `Owner: ${task.ownerRole}`}</small>
      {task.validationCommands.length > 0 && (
        <code>{task.validationCommands.slice(0, 2).join(" / ")}</code>
      )}
      {task.resultSummary && <small className="task-result-summary">{task.resultSummary}</small>}
      <select value={task.status} onChange={(event) => onMove(event.target.value as TaskStatus)}>
        {taskStatuses.map((status) => (
          <option key={status.id} value={status.id}>
            {status.label}
          </option>
        ))}
      </select>
    </div>
  );
}
