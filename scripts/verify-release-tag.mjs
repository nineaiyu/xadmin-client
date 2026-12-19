#!/usr/bin/env node
// 发布前 ref / tag 校验（publish-sdk.yml / publish-cli.yml 的发布 job 调用；dry-run 不调用）。
//
// 四层校验（纯函数位于 scripts/lib/publish-policy.mjs）：
// 1. 显式传入的 `--tag-prefix` 必须与 manifest 包名匹配（@xadmin-io/sdk → npm-sdk-v，
//    @xadmin-io/cli → npm-cli-v），防止 workflow 前缀写错互相串用；
// 2. github.ref_type 必须是 tag（在分支 / PR 上 dispatch 不能发布）；
// 3. 触发 ref 名（github.ref_name，即 tag 名）必须等于 `<prefix><manifest version>`；
// 4. `git tag --points-at HEAD` 必须包含该专属 tag（checkout 的提交确实被该 tag 指向）。
//
// 用法：
//   node scripts/verify-release-tag.mjs --manifest packages/xadmin-sdk/package.json \
//     --tag-prefix npm-sdk-v \
//     --ref-type "$GITHUB_REF_TYPE" --ref-name "$GITHUB_REF_NAME"
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  expectedReleaseTag,
  parseTagsPointingAtHead,
  validatePublishRefType,
  validateReleaseTag,
  validateReleaseTagPrefix,
  validateTagPointsAtHead
} from "./lib/publish-policy.mjs";

function readManifest(manifestPath) {
  const shown = path.resolve(manifestPath);
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(shown, "utf-8"));
  } catch (error) {
    throw new Error(
      `无法读取包清单 ${shown}：${error instanceof Error ? error.message : String(error)}`
    );
  }
  const name = typeof manifest?.name === "string" ? manifest.name.trim() : "";
  const version =
    typeof manifest?.version === "string" ? manifest.version.trim() : "";
  if (!version) throw new Error(`包清单缺少 version：${shown}`);
  return { name, version };
}

function readGitTagsAtHead(cwd) {
  try {
    const output = execFileSync("git", ["tag", "--points-at", "HEAD"], {
      cwd,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"]
    });
    return parseTagsPointingAtHead(output);
  } catch (error) {
    throw new Error(
      `读取 git tag 失败（CWD=${cwd}）：${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * 校验发布 ref / tag；返回 { ok, package, version, tagPrefix, expectedTag, tags, problems }
 * （不抛业务错误，便于单测与 CLI 输出）。tagPrefix 必填且须与 manifest 包名匹配。
 * tagsAtHead 可注入（单测用），缺省时执行 `git tag --points-at HEAD`。
 */
export function verifyReleaseTag({
  manifestPath,
  tagPrefix,
  refType,
  refName,
  cwd = process.cwd(),
  tagsAtHead
}) {
  const { name: packageName, version } = readManifest(manifestPath);
  const tags = Array.isArray(tagsAtHead)
    ? tagsAtHead.map(tag => String(tag).trim()).filter(Boolean)
    : readGitTagsAtHead(cwd);
  const problems = [
    validateReleaseTagPrefix(tagPrefix, packageName),
    validatePublishRefType(refType),
    validateReleaseTag(refName, version, packageName),
    validateTagPointsAtHead(tags, version, packageName)
  ].filter(problem => problem !== null);
  return {
    ok: problems.length === 0,
    package: packageName || null,
    version,
    tagPrefix: typeof tagPrefix === "string" ? tagPrefix.trim() : "",
    expectedTag: expectedReleaseTag(packageName, version),
    tags,
    problems
  };
}

function argValue(argv, flag) {
  const index = argv.indexOf(flag);
  if (index < 0) return "";
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`${flag} 缺少参数值`);
  }
  return value.trim();
}

function main(argv) {
  const manifestPath = argValue(argv, "--manifest");
  if (!manifestPath) {
    console.error("[release-tag] --manifest <package.json> 必填");
    process.exit(1);
  }
  let result;
  try {
    result = verifyReleaseTag({
      manifestPath,
      tagPrefix: argValue(argv, "--tag-prefix"),
      refType:
        argValue(argv, "--ref-type") || process.env.GITHUB_REF_TYPE || "",
      refName: argValue(argv, "--ref-name") || process.env.GITHUB_REF_NAME || ""
    });
  } catch (error) {
    console.error(
      `[release-tag] 校验失败：${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  }
  if (!result.ok) {
    for (const problem of result.problems) {
      console.error(`[release-tag] ${problem}`);
    }
    process.exit(1);
  }
  console.log(
    `[release-tag] ok：${result.package}@${result.version} tag=${result.expectedTag} @ ${result.tags.join(", ")}`
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2));
}
