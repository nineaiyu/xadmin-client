#!/usr/bin/env node
// 前端模块清单门禁（src/modules/manifest.json）。
//
// 口径：
// - 结构：schemaVersion / 模块 id 唯一 / level 合法 / depends 合法闭合无环；
// - ownership.views / api：glob 合法、每个 pattern 至少命中 1 个文件、同一文件不归属多个模块；
// - ownership.i18n：命名空间合法且唯一，模块语言包 zh-CN / en 成对存在，
//   顶层键与 ownership.i18n 完全一致；
// - 跨仓：同工作区存在服务端官方 `*/xadmin.json`（schemaVersion 2）时核对模块
//   id / level / depends 一致；服务端缺失时打印 [skip] 并以 0 退出。
//
// 用法：
//   node scripts/check-module-manifest.mjs            # 门禁（CI 用）
//   node scripts/check-module-manifest.mjs --report   # 仅报告，恒不失败
//   node scripts/check-module-manifest.mjs --write    # 从服务端官方清单生成清单
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_ROOT,
  listModuleLocaleFiles,
  loadManifest,
  validateManifest,
  validateOfficialModules,
  writeModuleManifestFromOfficial
} from "./module-manifest-lib.mjs";

const IS_MAIN =
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

/** 执行完整清单校验（供 CLI 与单测复用） */
export function checkModuleManifest(options = {}) {
  const rootDir = options.rootDir ?? DEFAULT_ROOT;
  let manifest;
  try {
    manifest = options.manifest ?? loadManifest(rootDir);
  } catch (error) {
    return {
      ok: false,
      errors: [
        `src/modules/manifest.json: 读取/解析失败：${String(error?.message ?? error).split("\n")[0]}`
      ],
      summary: { modules: 0, i18nNamespaces: 0, localeFiles: 0 },
      official: {
        skipped: true,
        reason: "清单读取失败",
        errors: [],
        moduleCount: 0,
        sources: []
      }
    };
  }
  const errors = [];
  const validation = validateManifest(manifest, {
    rootDir,
    checkFiles: options.checkFiles ?? true
  });
  errors.push(...validation.errors);
  const official =
    options.official ??
    validateOfficialModules(manifest, {
      rootDir,
      serverDir: options.serverDir,
      env: options.env
    });
  errors.push(...official.errors);
  const i18n = manifest?.ownership?.i18n ?? {};
  const i18nNamespaces = Object.values(i18n).reduce(
    (sum, list) => sum + (Array.isArray(list) ? list.length : 0),
    0
  );
  const localeFiles = listModuleLocaleFiles(manifest, rootDir).length;
  return {
    ok: errors.length === 0,
    errors,
    summary: {
      modules: Array.isArray(manifest?.modules) ? manifest.modules.length : 0,
      i18nNamespaces,
      localeFiles
    },
    official
  };
}

/** 输出检查结果并按模式决定是否失败退出 */
function reportCheckResult(result, reportOnly) {
  console.log(
    `模块清单门禁：模块 ${result.summary.modules} 个，` +
      `i18n 命名空间 ${result.summary.i18nNamespaces} 个，` +
      `模块语言包 ${result.summary.localeFiles} 个文件。`
  );
  if (result.official.skipped) {
    console.log(`[skip] 跨仓官方清单核对：${result.official.reason}`);
  } else {
    console.log(
      `跨仓官方清单核对：${result.official.sources.length} 个官方包、` +
        `${result.official.moduleCount} 个模块。`
    );
  }
  if (result.errors.length === 0) {
    console.log("模块清单门禁通过（结构、归属、语言包与官方清单一致）。");
    return;
  }
  const title = reportOnly
    ? "\n模块清单问题清单（--report 仅报告）："
    : "\n模块清单校验失败（文件 / 字段 / 原因）：";
  console.error(title);
  for (const item of result.errors) console.error(`  - ${item}`);
  if (!reportOnly) process.exit(1);
}

/** `--write`：由服务端官方清单派生并覆盖 src/modules/manifest.json 后再跑门禁 */
async function runWriteMode() {
  const written = await writeModuleManifestFromOfficial();
  if (!written.ok) {
    const title = written.skipped
      ? `[skip] 无法生成模块清单：${written.reason}`
      : "\n模块清单生成失败（官方清单校验未通过）：";
    console.error(title);
    if (!written.skipped) {
      for (const item of written.errors) console.error(`  - ${item}`);
    }
    process.exit(1);
  }
  console.log(
    `已从服务端官方清单生成 src/modules/manifest.json：` +
      `${written.sources.length} 个官方包、${written.moduleCount} 个模块。`
  );
  reportCheckResult(checkModuleManifest(), false);
}

if (IS_MAIN) {
  if (process.argv.includes("--write")) await runWriteMode();
  else
    reportCheckResult(checkModuleManifest(), process.argv.includes("--report"));
}
