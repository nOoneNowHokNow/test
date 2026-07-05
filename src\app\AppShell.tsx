import type { ReactNode } from "react";
import {
  ArrowRight,
  CircleDot,
  ClipboardList,
  Database,
  FileText,
  FolderPlus,
  MessageSquarePlus,
  MonitorCog,
  Search,
  SlidersHorizontal,
  TerminalSquare,
  Zap,
} from "lucide-react";
import { advancedNavigationItems, navigationItems } from "../data";
import type { PageId, ProjectRecord, RuntimeStatus } from "../types";

export const pageTitles: Record<PageId, string> = {
  command: "Command Center",
  projects: "Projects",
  history: "History",
  workspace: "Workspace",
  tasks: "Task Board",
  files: "File Center",
  research: "Research Center",
  runner: "Code Runner",
  output: "Output Center",
  settings: "Settings",
  "settings-release": "Release Readiness",
  "settings-sqlite": "SQLite inspection",
  "settings-backup": "Backup/restore",
  "settings-diagnostics": "Diagnostics",
};

type AppShellProps = {
  activePage: PageId;
  activeProjectId: string;
  children: ReactNode;
  projects: ProjectRecord[];
  runtimeStatus: RuntimeStatus;
  storageModeLabel: string;
  storageModeStatus: RuntimeStatus;
  onSelectPage: (page: PageId) => void;
  onSelectProject: (projectId: string) => void;
};

export function AppShell({
  activePage,
  activeProjectId,
  children,
  projects,
  runtimeStatus,
  storageModeLabel,
  storageModeStatus,
  onSelectPage,
  onSelectProject,
}: AppShellProps) {
  return (
    <div className="app-shell">
      <Sidebar
        activePage={activePage}
        activeProjectId={activeProjectId}
        projects={projects}
        onSelectPage={onSelectPage}
        onSelectProject={onSelectProject}
      />
      <main className={activePage === "command" ? "main-surface command-surface" : "main-surface"}>
        <header className="topbar">
          <div>
            <p className="eyebrow">Local-first AI workspace</p>
            <h1>{pageTitles[activePage]}</h1>
          </div>
          <div className="status-cluster" aria-label="Runtime status">
            <span className={`status-pill ${runtimeStatus.state}`}>
              <CircleDot size={14} />
              {runtimeStatus.message}
            </span>
            <span className={`status-pill ${storageModeStatus.state}`}>
              <Database size={14} />
              {storageModeLabel}
            </span>
          </div>
        </header>
        {children}
      </main>
    </div>
  );
}

function Sidebar({
  activePage,
  activeProjectId,
  projects,
  onSelectPage,
  onSelectProject,
}: {
  activePage: PageId;
  activeProjectId: string;
  projects: ProjectRecord[];
  onSelectPage: (page: PageId) => void;
  onSelectProject: (projectId: string) => void;
}) {
  const advancedPageActive = advancedNavigationItems.some((item) => item.id === activePage);

  return (
    <aside className="sidebar">
      <div className="brand">
        <img className="brand-logo" src="/brand/cluex-logo-dark.jpg" alt="Cluex" />
        <div>
          <strong>Cluex</strong>
          <span>AI workbench</span>
        </div>
      </div>

      <button className="primary-action" type="button" onClick={() => onSelectPage("command")}>
        <MessageSquarePlus size={17} />
        New task
      </button>

      <nav className="nav-list" aria-label="Main navigation">
        {navigationItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              className={activePage === item.id ? "nav-item active" : "nav-item"}
              key={`${item.id}:${item.label}`}
              type="button"
              onClick={() => onSelectPage(item.id)}
            >
              <Icon size={17} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <details className="advanced-tools" open={advancedPageActive}>
        <summary>Advanced tools</summary>
        <nav className="nav-list compact" aria-label="Advanced tools">
          {advancedNavigationItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                className={activePage === item.id ? "nav-item active" : "nav-item"}
                key={`${item.id}:${item.label}`}
                type="button"
                onClick={() => onSelectPage(item.id)}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </details>

      <section className="sidebar-section">
        <div className="section-label">Projects</div>
        <div className="project-list">
          {projects.map((project) => (
            <button
              className={activeProjectId === project.id ? "project-link active" : "project-link"}
              key={project.id}
              type="button"
              onClick={() => onSelectProject(project.id)}
            >
              <span>{project.name}</span>
              <small>{project.status}</small>
            </button>
          ))}
        </div>
      </section>

      <div className="account-strip">
        <div className="avatar">VA</div>
        <div>
          <strong>Local User</strong>
          <span>No cloud sync</span>
        </div>
      </div>
    </aside>
  );
}

export function PlaceholderPage({ page }: { page: PageId }) {
  const copy: Record<PageId, { icon: typeof Zap; title: string; body: string }> = {
    command: {
      icon: Zap,
      title: "Command Center",
      body: "Start with a goal, then Cluex turns it into plan, tasks, files, validation, and output.",
    },
    projects: {
      icon: FolderPlus,
      title: "Projects",
      body: "Create and track project memory, task status, files, logs, and outputs.",
    },
    history: {
      icon: ClipboardList,
      title: "History",
      body: "Review past agent runs, activity, tool results, validation, and final outputs.",
    },
    workspace: {
      icon: MonitorCog,
      title: "Workspace",
      body: "Inspect files, previews, agent context, and logs in one focused surface.",
    },
    tasks: {
      icon: CircleDot,
      title: "Task Board",
      body: "Move work through backlog, planning, progress, testing, done, or blocked states.",
    },
    files: {
      icon: FileText,
      title: "File Center",
      body: "Import, preview, summarize, and include local files in approved context.",
    },
    research: {
      icon: Search,
      title: "Research Center",
      body: "Use local files first and request network approval before external research.",
    },
    runner: {
      icon: TerminalSquare,
      title: "Code Runner",
      body: "Run tests and commands only after approval, with logs attached to tasks.",
    },
    output: {
      icon: ArrowRight,
      title: "Output Center",
      body: "Collect generated specs, reports, source output, validation results, and exports.",
    },
    settings: {
      icon: SlidersHorizontal,
      title: "Settings",
      body: "Configure local runtime profiles, permissions, and performance budgets.",
    },
    "settings-release": {
      icon: SlidersHorizontal,
      title: "Release Readiness",
      body: "Review release-hardening status and validation expectations.",
    },
    "settings-sqlite": {
      icon: SlidersHorizontal,
      title: "SQLite inspection",
      body: "Inspect local Project Brain storage status and snapshots.",
    },
    "settings-backup": {
      icon: SlidersHorizontal,
      title: "Backup/restore",
      body: "Export and preview local Project Brain metadata backups.",
    },
    "settings-diagnostics": {
      icon: SlidersHorizontal,
      title: "Diagnostics",
      body: "Check local runtime and backend diagnostics.",
    },
  };
  const Icon = copy[page].icon;

  return (
    <section className="empty-state">
      <Icon size={32} />
      <h2>{copy[page].title}</h2>
      <p>{copy[page].body}</p>
      <button className="compact-button" type="button">
        Open phase notes
        <ArrowRight size={16} />
      </button>
    </section>
  );
}
