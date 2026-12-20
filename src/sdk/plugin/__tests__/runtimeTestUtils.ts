import { defineComponent, h } from "vue";
import type { ExtensionDefinition } from "../extension";
import { sha256Hex } from "../runtimeChecksum";
import {
  parseRuntimeExtensionManifest,
  type RuntimeExtensionManifest
} from "../runtimeManifest";
import { DEFAULT_RUNTIME_EXTENSION_HOST_VERSION } from "../runtimeVersion";

/** 与宿主默认版本匹配的范围，避免测试夹具写死版本号 */
const DEFAULT_HOST_RANGE = `^${DEFAULT_RUNTIME_EXTENSION_HOST_VERSION}`;

export const ENTRY_URL = "/api/xadmin/extensions/acme-crm/1.0.0/entry.js";
export const STYLE_URL = "/api/xadmin/extensions/acme-crm/1.0.0/style.css";
export const ENTRY_CONTENT = "export default { id: 'acme-crm' };";
export const STYLE_CONTENT = ".acme { color: red; }";

export function slotComponent(name: string) {
  return defineComponent({ name, render: () => h("div") });
}

export function buildManifest(
  overrides: Record<string, unknown> = {}
): RuntimeExtensionManifest {
  return parseRuntimeExtensionManifest({
    schemaVersion: 1,
    id: "acme-crm",
    name: "Acme CRM",
    version: "1.0.0",
    host: DEFAULT_HOST_RANGE,
    sdk: "^1",
    entry: "entry.js",
    ...overrides
  });
}

export function buildDefinition(
  id = "acme-crm",
  options: { version?: string; slot?: string } = {}
): ExtensionDefinition {
  const definition: ExtensionDefinition = { id, name: "Acme CRM" };
  if (options.version !== undefined) definition.version = options.version;
  if (options.slot) {
    definition.contributions = {
      shellSlots: [{ slot: options.slot, component: slotComponent(id) }]
    };
  }
  return definition;
}

export function sha256(content: string): string {
  return sha256Hex(content);
}

export function createAbortError(): Error {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

export function mockResponse(body: string, status = 200): Response {
  const bytes = new TextEncoder().encode(body);
  const buffer = bytes.slice().buffer;
  const response = {
    ok: status >= 200 && status < 300,
    status,
    arrayBuffer: async () => buffer,
    json: async () => JSON.parse(body) as unknown
  };
  return response as Response;
}

function mockPayloadResponse(body: unknown, status = 200): Response {
  if (typeof body === "string") return mockResponse(body, status);
  const text = JSON.stringify(body);
  const bytes = new TextEncoder().encode(text);
  const response = {
    ok: status >= 200 && status < 300,
    status,
    arrayBuffer: async () => bytes.slice().buffer,
    json: async () => body,
    text: async () => text
  };
  return response as Response;
}

function requestUrl(input: RequestInfo | URL): string {
  return typeof input === "string"
    ? input
    : input instanceof URL
      ? input.toString()
      : input.url;
}

/**
 * 去掉入口地址的内容哈希查询串（`?v=<16 位十六进制>`）。
 * 入口 URL 现在带清单里的文件哈希；桩路由表仍按裸地址书写，查表时先精确后回退。
 */
function withoutContentHash(url: string): string {
  return url.replace(/\?v=[0-9a-f]{16}$/, "");
}

function routeOf<T>(routes: Record<string, T>, url: string): T | undefined {
  const exact = routes[url];
  return exact === undefined ? routes[withoutContentHash(url)] : exact;
}

/** 按 URL 路由返回字节 / JSON，记录请求地址与 AbortSignal（尊重已中止信号） */
export function createFetchMock(
  routes: Record<string, string | { body: string; status?: number }>
): {
  fetchImpl: typeof fetch;
  calls: string[];
  signals: Array<AbortSignal | undefined>;
} {
  const calls: string[] = [];
  const signals: Array<AbortSignal | undefined> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = requestUrl(input);
    const signal = init?.signal ?? undefined;
    calls.push(url);
    signals.push(signal);
    if (signal?.aborted) throw createAbortError();
    const entry = routeOf(routes, url);
    if (entry === undefined) return mockResponse("missing", 404);
    if (typeof entry === "string") return mockResponse(entry);
    return mockResponse(entry.body, entry.status ?? 200);
  };
  return { fetchImpl, calls, signals };
}

export interface DeferredFetchRequest {
  url: string;
  signal?: AbortSignal;
  resolve: (body: unknown, status?: number) => void;
  reject: (error: unknown) => void;
}

/** 挂起直到手动 resolve 的 fetch 模拟：遵守 AbortSignal，中止时 reject AbortError */
export function createDeferredFetch(): {
  fetchImpl: typeof fetch;
  calls: string[];
  signals: Array<AbortSignal | undefined>;
  pending: DeferredFetchRequest[];
} {
  const calls: string[] = [];
  const signals: Array<AbortSignal | undefined> = [];
  const pending: DeferredFetchRequest[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    const url = requestUrl(input);
    const signal = init?.signal ?? undefined;
    calls.push(url);
    signals.push(signal);
    return new Promise<Response>((resolve, reject) => {
      if (signal?.aborted) {
        reject(createAbortError());
        return;
      }
      const onAbort = () => reject(createAbortError());
      signal?.addEventListener("abort", onAbort, { once: true });
      pending.push({
        url,
        signal,
        resolve: (body, status = 200) => {
          signal?.removeEventListener("abort", onAbort);
          resolve(mockPayloadResponse(body, status));
        },
        reject: error => {
          signal?.removeEventListener("abort", onAbort);
          reject(error);
        }
      });
    });
  };
  return { fetchImpl, calls, signals, pending };
}

/** 按入口 URL 返回模块默认导出，记录加载地址（记录的是含内容哈希查询串的真实地址） */
export function createLoadModule(
  entries: Record<string, { default?: unknown } | Error>
): {
  loadModule: (url: string) => Promise<{ default?: unknown }>;
  urls: string[];
} {
  const urls: string[] = [];
  const loadModule = async (url: string) => {
    urls.push(url);
    const entry = routeOf(entries, url);
    if (entry === undefined) throw new Error(`未预期的模块地址：${url}`);
    if (entry instanceof Error) throw entry;
    return entry;
  };
  return { loadModule, urls };
}

export function styleLinks(id: string): HTMLLinkElement[] {
  return Array.from(
    document.querySelectorAll(`link[data-xadmin-runtime-ext="${id}"]`)
  ).filter((node): node is HTMLLinkElement => node instanceof HTMLLinkElement);
}

export function clearDomStyles(): void {
  for (const link of Array.from(
    document.querySelectorAll("link[data-xadmin-runtime-ext]")
  )) {
    link.remove();
  }
}

/** 构造带 files 校验和的清单与 fetch 路由 */
export function manifestWithChecksums(
  version = "1.0.0",
  extra: Record<string, unknown> = {}
): { manifest: RuntimeExtensionManifest; routes: Record<string, string> } {
  const base = `/api/xadmin/extensions/acme-crm/${version}`;
  return {
    manifest: buildManifest({
      version,
      styles: ["style.css"],
      files: {
        "entry.js": sha256(ENTRY_CONTENT),
        "style.css": sha256(STYLE_CONTENT)
      },
      ...extra
    }),
    routes: {
      [`${base}/entry.js`]: ENTRY_CONTENT,
      [`${base}/style.css`]: STYLE_CONTENT
    }
  };
}
