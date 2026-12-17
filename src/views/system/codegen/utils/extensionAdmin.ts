import type { ExtensionAdminProblem } from "@/api/system/extensionAdmin";

/** 是否 .zip 扩展归档（仅按扩展名判定，忽略大小写） */
export function isExtensionArchive(file: File): boolean {
  return file.name.toLowerCase().endsWith(".zip");
}

/** 合并并去重扩展问题条目（列表 / 操作失败可能返回同一问题） */
export function mergeExtensionProblems(
  ...groups: Array<ExtensionAdminProblem[] | undefined>
): ExtensionAdminProblem[] {
  const seen = new Set<string>();
  return groups
    .flatMap(group => group ?? [])
    .filter(item => {
      const key = `${item.code}|${item.package ?? ""}|${item.path ?? ""}|${item.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** 扩展条目忙态键（同 id 不同版本相互独立） */
export function extensionRowKey(id: string, version: string): string {
  return `${id}:${version}`;
}
