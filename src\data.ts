import {
  Bot,
  Bug,
  ClipboardList,
  Code2,
  Gauge,
  GitBranch,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { ModeItem } from "./types";
import {
  advancedNavigationItems,
  primaryNavigationItems,
} from "./app/navigation";
import { visibleModeDefinitions } from "./app/visibleModes";

export const navigationItems = primaryNavigationItems;

export { advancedNavigationItems };

export const modes: ModeItem[] = visibleModeDefinitions;

export const recentProjects = [
  { name: "Local AI Game Studio", status: "Planning", updated: "Today" },
  { name: "AI Local Optimization CPU", status: "Research", updated: "Yesterday" },
  { name: "Codex vs Claude Cowork", status: "Done", updated: "2 days ago" },
];

export const taskColumns = [
  {
    title: "Backlog",
    icon: ClipboardList,
    tasks: ["Local endpoint health check", "Project create/open flow"],
  },
  {
    title: "Planning",
    icon: Sparkles,
    tasks: ["Permission prompts", "Model profile presets"],
  },
  {
    title: "In Progress",
    icon: Wrench,
    tasks: ["Desktop shell"],
  },
  {
    title: "Testing",
    icon: Bug,
    tasks: ["Build verification"],
  },
  {
    title: "Done",
    icon: ShieldCheck,
    tasks: ["Foundation docs"],
  },
];

export const agentRoles = [
  { name: "Manager", detail: "Plans scope, risks, and validation", icon: Bot },
  { name: "Developer", detail: "Edits project files after approval", icon: Code2 },
  { name: "QA Reviewer", detail: "Checks edge cases and validation", icon: ShieldCheck },
  { name: "DevOps", detail: "Prepares local build and release steps", icon: GitBranch },
  { name: "Performance", detail: "Keeps work low-spec friendly", icon: Gauge },
];
