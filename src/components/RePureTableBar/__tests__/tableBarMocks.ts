import type { SortableEvent } from "sortablejs";
import { vi } from "vitest";

/**
 * RePureTableBar 挂载测试的环境替身。
 *
 * 只替换组件之外的四类依赖：本地存储与站点配置（偏好持久化的出口）、路由
 * （页面键来源）、拖拽引擎（交出拖拽结束回调以便模拟）、工具栏内联 svg
 * （测试环境没有 svg 组件化加载器）。组件自身的逻辑一律走真实实现。
 *
 * 使用方 spec 必须把本模块放在第一条 import，确保替身先于组件模块登记。
 */

/**
 * 拖拽结束回调实际依赖的事件面：组件只读取被拖节点，
 * 故替身只要求 `evt.item`，调用方无需拼出完整的 sortablejs 事件。
 */
export interface ColumnDragEnd {
  oldIndex?: number;
  newIndex?: number;
  evt: Pick<SortableEvent, "item">;
}

/** 表格偏好的本地存储键（命名空间替身 + STORAGE_KEY） */
export const PREFS_STORAGE_KEY = "xadmin-tablePrefs";
/** 当前路由 path：表格偏好的页面键 */
export const ROUTE_PATH = "/system/user";

/** 环境替身的可变状态（经 tableBarEnv 读取，不直接导出 hoisted 变量） */
const env = vi.hoisted(() => ({
  /** responsive-storage 的本地存储替身（键 = 命名空间前缀 + 键名，值为原始串） */
  store: new Map<string, unknown>(),
  /** 站点配置远端 PATCH（表格偏好跨设备层的出口） */
  setSiteConfig: vi.fn(),
  /** 站点配置 store 替身：TablePrefs 写入后应同步到 config */
  siteConfig: { config: {} as Record<string, unknown> },
  /** 当前路由 */
  route: { path: "/system/user" },
  /** 拖拽引擎替身：记录目标与回调，init / destroy 只计数 */
  sortable: {
    targets: [] as Array<() => unknown>,
    options: [] as Array<{ onEnd?: (payload: ColumnDragEnd) => void }>,
    init: vi.fn(),
    destroy: vi.fn()
  }
}));

/** 读取环境替身的可变状态（存储 / 远端调用 / 路由 / 拖拽引擎记录） */
export const tableBarEnv = () => env;

vi.mock("responsive-storage", () => ({
  default: {
    set: (key: string, value: unknown) => {
      env.store.set(key, value);
    },
    getData: (key: string, nameSpace?: string) => {
      const raw = env.store.get(`${nameSpace ?? ""}${key}`);
      if (raw === undefined) return undefined;
      try {
        return JSON.parse(String(raw));
      } catch {
        return raw;
      }
    }
  }
}));

vi.mock("@/api/config", () => ({
  configApi: { setSiteConfig: env.setSiteConfig }
}));

vi.mock("vue-router", () => ({
  useRoute: () => env.route
}));

vi.mock("@/store/utils", () => ({
  responsiveStorageNameSpace: () => "xadmin-"
}));

vi.mock("@/store/modules/siteConfig", () => ({
  useSiteConfigStoreHook: () => env.siteConfig
}));

vi.mock("@/store/modules/epTheme", () => ({
  useEpThemeStoreHook: () => ({ epThemeColor: "#409eff" })
}));

vi.mock("@/hooks/useSortable", () => ({
  useSortable: (
    target: () => unknown,
    options: { onEnd?: (payload: ColumnDragEnd) => void }
  ) => {
    env.sortable.targets.push(target);
    env.sortable.options.push(options);
    return { init: env.sortable.init, destroy: env.sortable.destroy };
  }
}));

vi.mock("@/assets/table-bar/drag.svg?component", () => ({
  default: { name: "StubDragIcon", template: '<i data-icon="drag" />' }
}));

vi.mock("@/assets/table-bar/expand.svg?component", () => ({
  default: { name: "StubExpandIcon", template: '<i data-icon="expand" />' }
}));

vi.mock("@/assets/table-bar/refresh.svg?component", () => ({
  default: { name: "StubRefreshIcon", template: '<i data-icon="refresh" />' }
}));

vi.mock("@/assets/table-bar/settings.svg?component", () => ({
  default: { name: "StubSettingIcon", template: '<i data-icon="settings" />' }
}));

vi.mock("@/assets/table-bar/collapse.svg?component", () => ({
  default: { name: "StubCollapseIcon", template: '<i data-icon="collapse" />' }
}));

/** 表格偏好类型（与 tablePrefsStorage 的 TablePrefs 同形） */
export interface StoredTablePrefs {
  size?: string;
  hidden?: string[];
  order?: string[];
}

/** 读取本地已存的全部页面偏好 */
export function readStoredPrefs(): Record<string, StoredTablePrefs> {
  const raw = env.store.get(PREFS_STORAGE_KEY);
  return raw
    ? (JSON.parse(String(raw)) as Record<string, StoredTablePrefs>)
    : {};
}

/** 预置某页面（缺省当前路由）的本地偏好，模拟「上次保存后刷新」 */
export function seedPrefs(prefs: StoredTablePrefs, page = ROUTE_PATH) {
  const map = { ...readStoredPrefs(), [page]: prefs };
  env.store.set(PREFS_STORAGE_KEY, JSON.stringify(map));
}

/** 用例间清理：存储、远端调用、store 同步态与拖拽引擎记录 */
export function resetTableBarMocks() {
  env.store.clear();
  env.setSiteConfig.mockClear();
  env.siteConfig.config = {};
  env.route.path = ROUTE_PATH;
  env.sortable.targets.length = 0;
  env.sortable.options.length = 0;
}
