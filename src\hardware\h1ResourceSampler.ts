import { getSystemResourceSnapshot, isTauriRuntime, type SystemResourceSnapshot } from "../tauriBackend";

export type H1RuntimeResourceSnapshot = {
  availableMemoryMb: number;
  capturedAt: string;
  source: "tauri-native" | "browser-device-memory-fallback" | "unknown";
  totalMemoryMb: number;
};

const BYTES_PER_MIB = 1024 * 1024;

export async function sampleH1RuntimeResources(
  nativeSnapshotReader: () => Promise<SystemResourceSnapshot> = getSystemResourceSnapshot,
): Promise<H1RuntimeResourceSnapshot> {
  if (isTauriRuntime()) {
    const snapshot = await nativeSnapshotReader();
    return {
      availableMemoryMb: Math.max(0, Math.floor(snapshot.availableMemoryBytes / BYTES_PER_MIB)),
      capturedAt: new Date(Number(snapshot.capturedAtUnixMs)).toISOString(),
      source: "tauri-native",
      totalMemoryMb: Math.max(0, Math.floor(snapshot.totalMemoryBytes / BYTES_PER_MIB)),
    };
  }

  const deviceMemoryGb = readBrowserDeviceMemoryGb();
  if (deviceMemoryGb > 0) {
    const totalMemoryMb = Math.floor(deviceMemoryGb * 1024);
    return {
      availableMemoryMb: Math.floor(totalMemoryMb * 0.5),
      capturedAt: new Date().toISOString(),
      source: "browser-device-memory-fallback",
      totalMemoryMb,
    };
  }

  return {
    availableMemoryMb: 0,
    capturedAt: new Date().toISOString(),
    source: "unknown",
    totalMemoryMb: 0,
  };
}

function readBrowserDeviceMemoryGb(): number {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const value = (nav as Navigator & { deviceMemory?: number } | undefined)?.deviceMemory;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
