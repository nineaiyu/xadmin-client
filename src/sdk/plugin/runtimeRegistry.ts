import type {
  LoadedRuntimeExtension,
  RuntimeExtensionLoadOptions
} from "./runtimeManifest";

/** 已加载 runtime 扩展表：按 id 索引，仅保留当前生效版本 */
const loadedExtensions = new Map<string, LoadedRuntimeExtension>();
/** 各条目加载时的样式选项（unload 时按原注入器清理） */
const styleOptionsById = new Map<string, RuntimeExtensionLoadOptions>();

export function getLoadedRuntimeExtension(
  id: string
): LoadedRuntimeExtension | undefined {
  return loadedExtensions.get(id);
}

export function getRuntimeExtensionStyleOptions(
  id: string
): RuntimeExtensionLoadOptions | undefined {
  return styleOptionsById.get(id);
}

export function setLoadedRuntimeExtension(
  entry: LoadedRuntimeExtension,
  options: RuntimeExtensionLoadOptions
): void {
  loadedExtensions.set(entry.id, entry);
  styleOptionsById.set(entry.id, options);
}

export function deleteLoadedRuntimeExtension(id: string): void {
  loadedExtensions.delete(id);
  styleOptionsById.delete(id);
}

/** 已加载条目副本数组（按 id 升序） */
export function listLoadedRuntimeExtensions(): LoadedRuntimeExtension[] {
  return Array.from(loadedExtensions.values())
    .map(entry => ({
      id: entry.id,
      version: entry.version,
      manifest: entry.manifest,
      definition: entry.definition,
      styleUrls: [...entry.styleUrls]
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function clearLoadedRuntimeExtensions(): void {
  loadedExtensions.clear();
  styleOptionsById.clear();
}
