import type { ProjectTemplateFile, ProjectTemplateId } from "./types";
import {
  getTemplateDescriptor,
  getTemplateDirectories,
  getTemplateFiles,
  templateRegistry,
  validateTemplateRelativePath,
} from "./projectIntelligence/templateRegistry";

export type ProjectTemplate = {
  id: ProjectTemplateId;
  label: string;
  description: string;
  files: ProjectTemplateFile[];
  directories: string[];
  validationCommands: string[];
  disabled?: boolean;
};

export const projectTemplates: ProjectTemplate[] = templateRegistry.map((descriptor) => ({
  id: descriptor.id as ProjectTemplateId,
  label: descriptor.displayName,
  description: descriptor.packageInstallRequired
    ? `${descriptor.displayName} starter. Dependencies are declared but never installed automatically.`
    : `${descriptor.displayName} starter with no automatic network or install step.`,
  files: descriptor.files,
  directories: descriptor.directories,
  validationCommands: descriptor.defaultValidation,
}));

export function getProjectTemplate(id: ProjectTemplateId): ProjectTemplate {
  const descriptor = getTemplateDescriptor(id);
  const template = projectTemplates.find((item) => item.id === descriptor.id);
  if (!template) {
    throw new Error(`Unknown project template: ${id}`);
  }
  return template;
}

export function suggestProjectTemplateId(message: string): ProjectTemplateId {
  const normalized = message.toLowerCase();
  if (/(tauri|desktop)/i.test(normalized)) {
    return "tauri_react";
  }
  if (/(fastapi|python)/i.test(normalized)) {
    return "python_fastapi";
  }
  if (/(api|server|backend)/i.test(normalized)) {
    return "node_api";
  }
  if (/(react|vite|todo app|เว็บ|web app)/i.test(normalized)) {
    return "react_vite_ts";
  }
  if (/(html|static)/i.test(normalized)) {
    return "static_html";
  }
  return "empty";
}

export function getTemplateAvailabilityMessage(id: ProjectTemplateId): string {
  const template = getProjectTemplate(id);
  const descriptor = getTemplateDescriptor(id);
  const installNotice = descriptor.packageInstallRequired
    ? " It declares dependencies but will not install them automatically."
    : "";
  return `${template.label} is enabled and can create deterministic local files.${installNotice}`;
}

export function validateTemplatePath(path: string): string {
  return validateTemplateRelativePath(path);
}

export function getTemplateFilesForNative(id: ProjectTemplateId): ProjectTemplateFile[] {
  return getTemplateFiles(id);
}

export function getTemplateDirectoriesForNative(id: ProjectTemplateId): string[] {
  return getTemplateDirectories(id);
}
