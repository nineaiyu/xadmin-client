import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModuleManifest } from "../scripts/module-manifest-lib.mjs";
import {
  VIRTUAL_DEV_MODULE_IDS,
  VIEW_LOADERS_VIRTUAL_ID,
  handleModulePruneWatchEvent,
  isModulePruneWatchPath,
  modulePrunePlugin,
  registerModulePruneDevWatcher,
  type ModulePruneDevContext
} from "./modulePrune.ts";

const ROOT = "/repo/client";
const EXPECTED_VIRTUAL_IDS = [
  "\0virtual:xadmin-module-view-loaders",
  "\0virtual:xadmin-module-route-declarations",
  "\0virtual:xadmin-module-locales"
];

const tempDirs: string[] = [];

function makeTempRoot(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "xadmin-module-prune-dev-"));
  tempDirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, ...rel.split("/"));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content, "utf8");
  }
  return root;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function createMockEnv(rootDir = ROOT) {
  const listeners = new Map<string, (file: string) => void>();
  const watcher = {
    on: vi.fn((event: string, listener: (file: string) => void) => {
      listeners.set(event, listener);
      return undefined;
    })
  };
  const modules = new Map(
    EXPECTED_VIRTUAL_IDS.map(id => [id, { id, name: id }])
  );
  const invalidated: unknown[] = [];
  const moduleGraph = {
    getModuleById: vi.fn((id: string) => modules.get(id)),
    invalidateModule: vi.fn((mod: unknown) => {
      invalidated.push(mod);
    })
  };
  const send = vi.fn();
  const clearCache = vi.fn();
  const context: ModulePruneDevContext = {
    rootDir,
    clearCache,
    moduleGraph,
    ws: { send }
  };
  return {
    listeners,
    watcher,
    moduleGraph,
    invalidated,
    send,
    clearCache,
    context
  };
}

describe("模块裁剪 dev watcher 路径判定", () => {
  it("命中 src/views、src/extensions、src/modules 下文件与目录本身", () => {
    const paths = [
      "src/views/chat/index.vue",
      "src/extensions/demo/index.vue",
      "src/modules/chat/locales/zh-CN.yaml",
      `${ROOT}/src/views/chat/index.vue`,
      `${ROOT}/src/extensions/demo/routes.ts`,
      `${ROOT}/src/modules/chat`,
      `${ROOT}/src/views`,
      `${ROOT}/src/modules`
    ];
    for (const file of paths) {
      expect(isModulePruneWatchPath(file, ROOT)).toBe(true);
    }
  });

  it("不命中无关目录、前缀相似的目录或虚拟模块 id", () => {
    const paths = [
      "src/utils/a.ts",
      "src/api/chat.ts",
      `${ROOT}/src/utils/view.ts`,
      `${ROOT}/src/viewsx/a.vue`,
      `${ROOT}/src/modules-extra/a.ts`,
      "/other/repo/src/views/a.vue",
      `${ROOT}/src`,
      "\0virtual:xadmin-module-view-loaders",
      ""
    ];
    for (const file of paths) {
      expect(isModulePruneWatchPath(file, ROOT)).toBe(false);
    }
  });

  it("导出的三个虚拟模块 id 与协议一致", () => {
    expect([...VIRTUAL_DEV_MODULE_IDS]).toEqual(EXPECTED_VIRTUAL_IDS);
  });
});

describe("模块裁剪 dev watcher 事件失效", () => {
  it("注册四个文件系统事件监听", () => {
    const env = createMockEnv();
    registerModulePruneDevWatcher(env.watcher, env.context);
    expect(env.watcher.on.mock.calls.map(call => call[0])).toEqual([
      "add",
      "unlink",
      "addDir",
      "unlinkDir"
    ]);
    expect(env.listeners.size).toBe(4);
  });

  it.each([
    ["add", `${ROOT}/src/views/chat/index.vue`],
    ["unlink", `${ROOT}/src/extensions/demo/routes.ts`],
    ["addDir", `${ROOT}/src/modules/chat`],
    ["unlinkDir", `${ROOT}/src/views/old-page`]
  ])("事件 %s 命中目录时清缓存、失效三个虚拟模块并整页刷新", (event, file) => {
    const env = createMockEnv();
    registerModulePruneDevWatcher(env.watcher, env.context);
    const listener = env.listeners.get(event);
    expect(listener).toBeDefined();

    listener?.(file);

    expect(env.clearCache).toHaveBeenCalledTimes(1);
    expect(env.moduleGraph.getModuleById.mock.calls.map(c => c[0])).toEqual(
      EXPECTED_VIRTUAL_IDS
    );
    expect(env.invalidated).toHaveLength(3);
    expect(env.invalidated.map(item => (item as { id: string }).id)).toEqual(
      EXPECTED_VIRTUAL_IDS
    );
    expect(env.moduleGraph.invalidateModule).toHaveBeenCalledTimes(3);
    expect(env.send).toHaveBeenCalledWith({ type: "full-reload" });
  });

  it("无关路径与未监听事件不触发失效", () => {
    const env = createMockEnv();
    registerModulePruneDevWatcher(env.watcher, env.context);
    const addListener = env.listeners.get("add");
    addListener?.(`${ROOT}/src/utils/helper.ts`);
    addListener?.("/other/repo/src/views/a.vue");
    expect(env.clearCache).not.toHaveBeenCalled();
    expect(env.moduleGraph.invalidateModule).not.toHaveBeenCalled();
    expect(env.send).not.toHaveBeenCalled();

    expect(
      handleModulePruneWatchEvent(
        "change",
        `${ROOT}/src/views/chat/index.vue`,
        env.context
      )
    ).toBe(false);
    expect(env.clearCache).not.toHaveBeenCalled();
  });

  it("moduleGraph 未命中对应虚拟模块时跳过该节点但仍刷新", () => {
    const env = createMockEnv();
    env.moduleGraph.getModuleById.mockImplementation(id =>
      id === EXPECTED_VIRTUAL_IDS[1] ? { id, name: id } : undefined
    );
    const handled = handleModulePruneWatchEvent(
      "add",
      `${ROOT}/src/views/chat/index.vue`,
      env.context
    );
    expect(handled).toBe(true);
    expect(env.clearCache).toHaveBeenCalledTimes(1);
    expect(env.invalidated).toEqual([
      { id: EXPECTED_VIRTUAL_IDS[1], name: EXPECTED_VIRTUAL_IDS[1] }
    ]);
    expect(env.send).toHaveBeenCalledWith({ type: "full-reload" });
  });
});

describe("modulePrunePlugin configureServer 接线", () => {
  function fixtureManifest(): ModuleManifest {
    return {
      schemaVersion: 1,
      modules: [
        { id: "core_base", level: "core", depends: [] },
        { id: "chat", level: "optional", depends: ["core_base"] }
      ],
      ownership: {
        views: { chat: ["chat/**"] },
        api: { chat: ["chat.ts"] },
        i18n: {}
      }
    };
  }

  it("监听 add 后清空虚拟模块缓存，后续 load 重新扫描新增文件", () => {
    const root = makeTempRoot({
      "src/views/chat/index.vue": "<template><div /></template>",
      "src/api/chat.ts": "export const chatApi = 1;",
      "locales/zh-CN.yaml": "menus: {}"
    });
    const manifest = fixtureManifest();
    const plugin = modulePrunePlugin({
      rootDir: root,
      env: {},
      manifest
    });
    const hook = plugin.configureServer;
    expect(typeof hook).toBe("function");

    const env = createMockEnv(root);
    const mockServer = {
      watcher: env.watcher,
      moduleGraph: env.moduleGraph,
      ws: { send: env.send }
    };
    if (typeof hook === "function") {
      Reflect.apply(hook, plugin, [mockServer]);
    }

    const resolveHook = plugin.resolveId;
    if (typeof resolveHook !== "function") {
      throw new Error("resolveId hook 不是函数");
    }
    const virtualId = resolveHook.call(
      plugin as never,
      VIEW_LOADERS_VIRTUAL_ID,
      undefined,
      { isEntry: false }
    );
    expect(virtualId).toBe("\0virtual:xadmin-module-view-loaders");
    const loadHook = plugin.load;
    if (typeof loadHook !== "function") {
      throw new Error("load hook 不是函数");
    }
    const first = loadHook.call(plugin as never, String(virtualId));
    expect(String(first)).toContain("/src/views/chat/index.vue");
    expect(String(first)).not.toContain("/src/views/extra/index.vue");

    mkdirSync(path.join(root, "src/views/extra"), { recursive: true });
    writeFileSync(
      path.join(root, "src/views/extra/index.vue"),
      "<template><div /></template>",
      "utf8"
    );
    const addListener = env.listeners.get("add");
    expect(addListener).toBeDefined();
    addListener?.(path.join(root, "src/views/extra/index.vue"));
    expect(env.invalidated).toHaveLength(3);
    expect(env.send).toHaveBeenCalledWith({ type: "full-reload" });

    const second = loadHook.call(plugin as never, String(virtualId));
    expect(String(second)).toContain("/src/views/extra/index.vue");
  });
});
