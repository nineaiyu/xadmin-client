import type { RuntimeExtensionLoadOptions } from "./runtimeManifest";

/** 运行时注入的扩展样式 <link> 标记属性 */
export const RUNTIME_EXTENSION_STYLE_ATTRIBUTE = "data-xadmin-runtime-ext";

function escapeAttributeValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** 注入单条扩展样式：优先使用注入的 injectStyle，默认向 head 追加带标记的 link */
export function injectRuntimeExtensionStyle(
  url: string,
  id: string,
  options: RuntimeExtensionLoadOptions
): void {
  if (options.injectStyle) {
    options.injectStyle(url, id);
    return;
  }
  if (typeof document === "undefined") return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = url;
  link.setAttribute(RUNTIME_EXTENSION_STYLE_ATTRIBUTE, id);
  document.head.appendChild(link);
}

/** 移除扩展样式：优先使用注入的 removeStyle，默认按标记属性 + href 清理 DOM */
export function removeRuntimeExtensionStyles(
  styleUrls: readonly string[],
  id: string,
  options: RuntimeExtensionLoadOptions
): void {
  for (const url of styleUrls) {
    if (options.removeStyle) {
      options.removeStyle(url, id);
      continue;
    }
    if (typeof document === "undefined") continue;
    const selector = `link[${RUNTIME_EXTENSION_STYLE_ATTRIBUTE}="${escapeAttributeValue(id)}"]`;
    for (const node of Array.from(document.querySelectorAll(selector))) {
      if (!(node instanceof HTMLLinkElement)) continue;
      if (node.getAttribute("href") === url || node.href === url) node.remove();
    }
  }
}
