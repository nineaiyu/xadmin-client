import { afterEach, beforeEach, vi } from "vitest";
import {
  ensureAllExtensionLocales,
  ensureAllModuleLocales,
  ensureLocale
} from "@/plugins/i18n";

// 模块独占词条与源码扩展词条在生产按路由懒加载；单测直接 mount 组件/工具函数时统一预加载，
// 避免断言读到未加载的原始 key（同时预加载 en，语言切换用例不依赖调用顺序）
await ensureLocale("en");
await ensureAllModuleLocales();
await ensureAllExtensionLocales();

// jsdom 中缺失的浏览器 API（element-plus / responsive-storage 依赖），统一补齐
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: vi.fn().mockImplementation(query => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn()
  }))
});

class ResizeObserverMock {
  // eslint-disable-next-line @typescript-eslint/no-empty-function
  observe(): void {}

  // eslint-disable-next-line @typescript-eslint/no-empty-function
  unobserve(): void {}

  // eslint-disable-next-line @typescript-eslint/no-empty-function
  disconnect(): void {}
}

window.ResizeObserver = ResizeObserverMock;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});
