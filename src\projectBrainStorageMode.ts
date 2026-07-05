export type ProjectBrainStorageMode = "localStorage" | "sqlite" | "sqlite-read";

export type ProjectBrainStorageModeSettings = {
  mode: ProjectBrainStorageMode;
  updatedAt: string;
};

const STORAGE_MODE_KEY = "cluex.projectBrain.storageMode.v1";

export function loadProjectBrainStorageMode(): ProjectBrainStorageModeSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_MODE_KEY);
    if (!raw) {
      return createDefaultStorageMode();
    }

    const parsed = JSON.parse(raw) as Partial<ProjectBrainStorageModeSettings>;
    if (parsed.mode !== "localStorage" && parsed.mode !== "sqlite" && parsed.mode !== "sqlite-read") {
      return createDefaultStorageMode();
    }

    return {
      mode: parsed.mode,
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return createDefaultStorageMode();
  }
}

export function saveProjectBrainStorageMode(mode: ProjectBrainStorageMode) {
  const settings: ProjectBrainStorageModeSettings = {
    mode,
    updatedAt: new Date().toISOString(),
  };
  window.localStorage.setItem(STORAGE_MODE_KEY, JSON.stringify(settings));
  return settings;
}

function createDefaultStorageMode(): ProjectBrainStorageModeSettings {
  return {
    mode: "localStorage",
    updatedAt: new Date().toISOString(),
  };
}
