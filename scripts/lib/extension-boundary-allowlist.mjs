// 扩展边界门禁的共享依赖白名单。
// 唯一来源是 `packages/xadmin-cli/src/runtime-shared.json`：宿主 import map、
// CLI 构建外置清单与这里的门禁白名单必须同源，避免“文档/门禁放行、真实宿主加载失败”。
import runtimeSharedManifest from "../../packages/xadmin-cli/src/runtime-shared.json" with { type: "json" };

/** SDK 门面：既可由包名导入，也兼容宿主别名 */
export const SDK_FACADE_SPECIFIER = "@xadmin-io/sdk";

/** 共享运行时清单里的全部裸说明符（含 SDK 门面） */
export const SHARED_RUNTIME_SPECIFIERS = Object.freeze(
  runtimeSharedManifest.modules.map(item => item.specifier)
);

/** 扩展源码可以直接导入的共享依赖白名单（SDK 门面单独按门面规则处理） */
export const ALLOWED_EXTENSION_PACKAGES = Object.freeze(
  SHARED_RUNTIME_SPECIFIERS.filter(
    specifier => specifier !== SDK_FACADE_SPECIFIER
  )
);
