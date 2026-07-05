import { isTauriRuntime } from "../tauriBackend";

export type DurableStorageMode = "sqlite" | "localStorage";

export function chooseDurableStorageMode(): DurableStorageMode {
  return isTauriRuntime() ? "sqlite" : "localStorage";
}

export function storageStatusLabel(mode: DurableStorageMode): string {
  return mode === "sqlite" ? "Storage: SQLite active" : "Storage: localStorage fallback";
}
