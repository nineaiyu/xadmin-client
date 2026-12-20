import { createHash } from "node:crypto";

import type {
  ModuleManifest,
  ModuleResolution
} from "../scripts/module-manifest-lib.mjs";

/**
 * 模块组合签名（与后端 `common.core.modules.signature.module_combination_signature` 同算法）：
 * `sha256("\n".join(sorted(f"{id}:{level}")))[:16]`。
 */
export function moduleCombinationSignature(
  manifest: ModuleManifest,
  enabled: Iterable<string>
): string {
  const levels = new Map(manifest.modules.map(item => [item.id, item.level]));
  const enabledSet = new Set(enabled);
  const lines = manifest.modules
    .filter(item => enabledSet.has(item.id))
    .map(item => `${item.id}:${levels.get(item.id)}`)
    .sort();
  return createHash("sha256")
    .update(lines.join("\n"), "utf8")
    .digest("hex")
    .slice(0, 16);
}

export interface BuildModuleIdentity {
  signature: string;
  moduleIds: string[];
}

export function buildModuleIdentity(
  manifest: ModuleManifest,
  resolution: ModuleResolution
): BuildModuleIdentity {
  return {
    signature: moduleCombinationSignature(manifest, resolution.enabled),
    moduleIds: [...resolution.enabled].sort()
  };
}
