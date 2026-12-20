import type { SystemModulesData } from "@/api/system/modules";

/**
 * 前后端模块组合对账：后端返回生效模块集合签名（`module_signature`），前端构建期
 * 把启用模块集合的签名与 id 列表经 Vite `define` 注入产物，管理页运行期比对并告警。
 */

export interface BuildModuleIdentity {
  signature: string;
  moduleIds: string[];
}

export interface ModuleSignatureComparison {
  mismatch: boolean;
  backendSignature: string;
  buildSignature: string;
  missingInBuild: string[];
  extraInBuild: string[];
}

/** 读取构建期注入的模块组合身份（未注入时返回空值，调用方按未知处理不告警） */
export function readBuildModuleIdentity(): BuildModuleIdentity {
  const signature =
    typeof __XADMIN_BUILD_MODULE_SIGNATURE__ !== "undefined"
      ? __XADMIN_BUILD_MODULE_SIGNATURE__
      : "";
  const moduleIds =
    typeof __XADMIN_BUILD_MODULE_IDS__ !== "undefined" &&
    Array.isArray(__XADMIN_BUILD_MODULE_IDS__)
      ? __XADMIN_BUILD_MODULE_IDS__
      : [];
  return {
    signature: String(signature ?? ""),
    moduleIds: moduleIds.map(String)
  };
}

/** 比对后端生效签名与构建期签名；任一方缺失时不告警（兼容局部 mock / 旧后端） */
export function compareModuleSignature(
  data:
    Pick<SystemModulesData, "module_signature" | "modules"> | null | undefined,
  build: BuildModuleIdentity = readBuildModuleIdentity()
): ModuleSignatureComparison {
  const backendSignature = String(data?.module_signature ?? "").trim();
  const buildSignature = String(build?.signature ?? "").trim();
  const base = {
    mismatch: false,
    backendSignature,
    buildSignature,
    missingInBuild: [] as string[],
    extraInBuild: [] as string[]
  };
  if (!backendSignature || !buildSignature) return base;
  const backendIds = (data?.modules ?? [])
    .filter(row => Boolean(row.enabled))
    .map(row => String(row.id))
    .sort();
  const buildIds = [...new Set((build.moduleIds ?? []).map(String))].sort();
  const buildSet = new Set(buildIds);
  const backendSet = new Set(backendIds);
  return {
    mismatch: backendSignature !== buildSignature,
    backendSignature,
    buildSignature,
    missingInBuild: backendIds.filter(id => !buildSet.has(id)),
    extraInBuild: buildIds.filter(id => !backendSet.has(id))
  };
}
