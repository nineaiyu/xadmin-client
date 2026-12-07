import "./versionCheckMocks";
import { chartTheme, versionRocket } from "./versionCheckMocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { emitter } from "@/utils/mitt";
import { setCheckUpdatesEnabled } from "@/utils/autoUpdate";
import {
  startAppVersionCheck,
  shouldStartVersionCheck,
  VERSION_CHECK_POLLING_MS
} from "@/app/useVersionCheck";

let dispose: (() => void) | undefined;

beforeEach(() => {
  // vitest.config.ts 未注入构建期 __APP_INFO__，测试侧给出最小替身
  vi.stubGlobal("__APP_INFO__", {
    pkg: { name: "xadmin", version: "9.9.9" }
  });
  window.localStorage.clear();
  versionRocket.checkVersion.mockReset();
  versionRocket.unCheckVersion.mockReset();
  chartTheme.epColor.mockReset();
  chartTheme.epColor.mockReturnValue("#409eff");
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("shouldStartVersionCheck：启动时机", () => {
  it("仅生产构建且开关开启时启动", () => {
    expect(shouldStartVersionCheck("production", true)).toBe(true);
    expect(shouldStartVersionCheck("production", false)).toBe(false);
    expect(shouldStartVersionCheck("development", true)).toBe(false);
    expect(shouldStartVersionCheck("test", true)).toBe(false);
  });
});

describe("startAppVersionCheck：初始启动与事件启停", () => {
  it("生产构建 + 开关开启时立即启动轮询，参数与历史口径一致", async () => {
    vi.stubEnv("MODE", "production");
    setCheckUpdatesEnabled(true);
    dispose = startAppVersionCheck();
    await flushPromises();

    expect(versionRocket.checkVersion).toHaveBeenCalledTimes(1);
    const [config, options] = versionRocket.checkVersion.mock.calls[0];
    expect(config).toEqual({
      pollingTime: VERSION_CHECK_POLLING_MS,
      localPackageVersion: __APP_INFO__.pkg.version,
      originVersionFileUrl: `${location.origin}/version.json`
    });
    expect(options.title).toBe(__APP_INFO__.pkg.name);
    expect(options.description).toBeTruthy();
    expect(options.buttonText).toBeTruthy();
    expect(options.primaryColor).toBe("#409eff");
  });

  it("非生产构建即使开关开启也不轮询", async () => {
    setCheckUpdatesEnabled(true);
    dispose = startAppVersionCheck();
    await flushPromises();
    expect(versionRocket.checkVersion).not.toHaveBeenCalled();
  });

  it("生产构建但开关关闭时不启动，事件可实时启停", async () => {
    vi.stubEnv("MODE", "production");
    setCheckUpdatesEnabled(false);
    dispose = startAppVersionCheck();
    await flushPromises();
    expect(versionRocket.checkVersion).not.toHaveBeenCalled();

    emitter.emit("checkUpdatesChange", true);
    await flushPromises();
    expect(versionRocket.checkVersion).toHaveBeenCalledTimes(1);

    emitter.emit("checkUpdatesChange", false);
    await flushPromises();
    expect(versionRocket.unCheckVersion).toHaveBeenCalledWith({
      closeDialog: true,
      closeWorker: true
    });
  });

  it("非生产构建也可由设置面板事件临时开启", async () => {
    setCheckUpdatesEnabled(false);
    dispose = startAppVersionCheck();
    await flushPromises();

    emitter.emit("checkUpdatesChange", true);
    await flushPromises();
    expect(versionRocket.checkVersion).toHaveBeenCalledTimes(1);
  });

  it("退订后事件不再触发轮询（组件卸载清理）", async () => {
    setCheckUpdatesEnabled(false);
    dispose = startAppVersionCheck();
    await flushPromises();

    dispose();
    dispose = undefined;
    emitter.emit("checkUpdatesChange", true);
    await flushPromises();
    expect(versionRocket.checkVersion).not.toHaveBeenCalled();
  });
});
