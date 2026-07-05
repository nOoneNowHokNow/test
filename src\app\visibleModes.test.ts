import { describe, expect, it } from "vitest";
import {
  isDeployVisibleAsPrimaryMode,
  mapVisibleModeToDefaultIntent,
  visibleModeDefinitions,
} from "./visibleModes";
import { advancedNavigationItems, primaryNavigationItems } from "./navigation";

describe("visible mode and navigation configuration", () => {
  it("exposes primary user modes including durable Autonomous Task", () => {
    expect(visibleModeDefinitions.map((mode) => mode.label)).toEqual([
      "Fast",
      "Default",
      "Quality",
      "Autonomous Task",
    ]);
  });

  it("keeps auto and deploy out of the visible primary mode selector", () => {
    expect(visibleModeDefinitions.map((mode) => mode.id)).not.toContain("auto");
    expect(visibleModeDefinitions.map((mode) => mode.id)).not.toContain("deploy");
    expect(isDeployVisibleAsPrimaryMode()).toBe(false);
  });

  it("maps visible modes to compatible internal task intents", () => {
    expect(mapVisibleModeToDefaultIntent("auto")).toBe("plan");
    expect(mapVisibleModeToDefaultIntent("fast")).toBe("build");
    expect(mapVisibleModeToDefaultIntent("default")).toBe("plan");
    expect(mapVisibleModeToDefaultIntent("quality")).toBe("review");
    expect(mapVisibleModeToDefaultIntent("autonomous")).toBe("build");
  });

  it("keeps primary navigation focused on core workspace pages", () => {
    expect(primaryNavigationItems.map((item) => item.label)).toEqual([
      "New Task",
      "Projects",
      "History",
      "Settings",
    ]);
  });

  it("keeps expected advanced tools available", () => {
    const labels = advancedNavigationItems.map((item) => item.label);
    expect(labels).toContain("Files");
    expect(labels).toContain("Code Runner");
    expect(labels).toContain("Output");
    expect(labels).toContain("Research");
  });

  it("uses unique advanced navigation ids for settings subsections", () => {
    const routeKeys = advancedNavigationItems.map((item) => item.id);
    expect(new Set(routeKeys).size).toBe(routeKeys.length);
    expect(routeKeys).toEqual(
      expect.arrayContaining([
        "settings-release",
        "settings-sqlite",
        "settings-backup",
        "settings-diagnostics",
      ]),
    );
  });
});
