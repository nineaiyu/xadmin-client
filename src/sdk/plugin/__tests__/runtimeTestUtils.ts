import { defineComponent, h } from "vue";
import type { ExtensionDefinition } from "../extension";
import { sha256Hex } from "../runtimeChecksum";
import {
  parseRuntimeExtensionManifest,
  type RuntimeExtensionManifest
} from "../runtimeManifest";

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
    host: "^5.1",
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

/** 按 URL 路由返回字节 / JSON，记录请求地址 */
export function createFetchMock(
  routes: Record<string, string | { body: string; status?: number }>
): { fetchImpl: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (input: RequestInfo | URL) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    calls.push(url);
    const entry = routes[url];
    if (entry === undefined) return mockResponse("missing", 404);
    if (typeof entry === "string") return mockResponse(entry);
    return mockResponse(entry.body, entry.status ?? 200);
  };
  return { fetchImpl, calls };
}

/** 按入口 URL 返回模块默认导出，记录加载地址 */
export function createLoadModule(
  entries: Record<string, { default?: unknown } | Error>
): {
  loadModule: (url: string) => Promise<{ default?: unknown }>;
  urls: string[];
} {
  const urls: string[] = [];
  const loadModule = async (url: string) => {
    urls.push(url);
    const entry = entries[url];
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
