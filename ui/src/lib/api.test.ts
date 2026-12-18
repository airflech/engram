import { beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);

import { getAppInfo } from "./api";

describe("getAppInfo", () => {
  beforeEach(() => {
    core.invoke.mockReset();
    core.isTauri.mockReset();
  });

  it("returns null outside the desktop shell without calling the backend", async () => {
    core.isTauri.mockReturnValue(false);
    await expect(getAppInfo()).resolves.toBeNull();
    expect(core.invoke).not.toHaveBeenCalled();
  });

  it("calls the app_info command inside the desktop shell", async () => {
    const info = { version: "0.1.0", schemaVersion: 1, spaces: 0 };
    core.isTauri.mockReturnValue(true);
    core.invoke.mockResolvedValue(info);
    await expect(getAppInfo()).resolves.toEqual(info);
    expect(core.invoke).toHaveBeenCalledWith("app_info");
  });
});
