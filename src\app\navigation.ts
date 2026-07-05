import {
  Archive,
  ClipboardList,
  Database,
  FileArchive,
  FileText,
  Folder,
  History,
  Home,
  LayoutDashboard,
  Search,
  Settings,
  Stethoscope,
  TerminalSquare,
} from "lucide-react";
import type { NavigationItem } from "../types";

export const primaryNavigationItems: NavigationItem[] = [
  { id: "command", label: "New Task", icon: Home },
  { id: "projects", label: "Projects", icon: Folder },
  { id: "history", label: "History", icon: History },
  { id: "settings", label: "Settings", icon: Settings },
];

export const advancedNavigationItems: NavigationItem[] = [
  { id: "workspace", label: "Workspace", icon: LayoutDashboard },
  { id: "files", label: "Files", icon: FileText },
  { id: "runner", label: "Code Runner", icon: TerminalSquare },
  { id: "output", label: "Output", icon: Archive },
  { id: "tasks", label: "Task Board", icon: ClipboardList },
  { id: "research", label: "Research", icon: Search },
  { id: "settings-release", label: "Release Readiness", icon: Stethoscope },
  { id: "settings-sqlite", label: "SQLite inspection", icon: Database },
  { id: "settings-backup", label: "Backup/restore", icon: FileArchive },
  { id: "settings-diagnostics", label: "Diagnostics", icon: Stethoscope },
];
