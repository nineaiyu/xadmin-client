// npm 发布安全策略（publish-sdk.mjs / publish-cli.mjs 共用，纯函数便于单测）。
//
// 约束：
//   - 发布 tag 必须与 package.json 的 version 一致（允许 v 前缀）；
//   - 仅允许从 git tag 触发发布（github.ref_type == 'tag'），且
//     `git tag --points-at HEAD` 必须包含与包版本一致的 tag（防止任意分支 dispatch 误发）；
//   - npm dist-tag 只允许白名单取值，避免任意 ref 发布到意外标签；
//   - 发布鉴权至少满足一项：一次性 OTP（--otp，6 位数字）或 GitHub Actions OIDC
//     provenance（--provenance）。provenance 需要 workflow 的 `id-token: write`
//     与能匹配仓库的 package.json `repository` 字段；
//   - npm CLI 11.5.1+ 在 npmjs.com 配置 Trusted Publishing 后可不使用 NPM_TOKEN，
//     该模式同样依赖 `id-token: write` 与 provenance。
//
// 注意：本文件只是静态校验；真正的 npm 侧限制（不可变版本、token 权限）仍由 registry 执行。

/** 允许发布的 npm dist-tag 白名单（新增标签需显式评审） */
export const DIST_TAG_WHITELIST = Object.freeze([
  "latest",
  "next",
  "beta",
  "rc"
]);

/** 校验 npm dist-tag；合法返回 null，否则返回可直接展示的问题描述 */
export function validateDistTag(tag) {
  const value = typeof tag === "string" ? tag.trim() : "";
  if (!value) return `无效的 dist-tag：${tag}`;
  if (!DIST_TAG_WHITELIST.includes(value)) {
    return `dist-tag 不在白名单内：${value}（允许：${DIST_TAG_WHITELIST.join(" / ")}）`;
  }
  return null;
}

/** 去掉发布 tag 的 v 前缀，返回可比较的版本字符串 */
export function normalizeReleaseTag(tag) {
  return String(tag ?? "")
    .trim()
    .replace(/^v/i, "");
}

/** 校验发布 tag 与包版本一致；合法返回 null，否则返回问题描述 */
export function validateReleaseTag(releaseTag, version) {
  const raw = typeof releaseTag === "string" ? releaseTag.trim() : "";
  if (!raw) {
    return "缺少发布 tag：请传 --release-tag <vX.Y.Z>（必须与 package.json version 一致）";
  }
  if (!version || normalizeReleaseTag(raw) !== version) {
    return `发布 tag 与包版本不一致：tag=${raw} version=${version ?? "unknown"}`;
  }
  return null;
}

/** 校验 GitHub Actions 触发 ref 类型：仅 tag ref 允许真正发布 */
export function validatePublishRefType(refType) {
  const value = typeof refType === "string" ? refType.trim() : "";
  if (value !== "tag") {
    return `仅允许从 git tag 触发发布：当前 github.ref_type=${value || "<空>"}（请选择 tag ref 后 dispatch，不要在分支上发布）`;
  }
  return null;
}

/** 解析 `git tag --points-at HEAD` 的逐行输出为 tag 名列表 */
export function parseTagsPointingAtHead(output) {
  return String(output ?? "")
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
}

/** 校验 HEAD 上存在与包版本一致的 tag（允许 v 前缀）；缺失返回问题描述 */
export function validateTagPointsAtHead(tags, version) {
  const list = (Array.isArray(tags) ? tags : [])
    .map(tag => String(tag).trim())
    .filter(Boolean);
  if (!version) {
    return "无法校验 HEAD 上的 git tag：缺少 package.json version";
  }
  if (list.some(tag => normalizeReleaseTag(tag) === version)) return null;
  return `HEAD 上没有与包版本一致的 git tag：version=${version}，git tag --points-at HEAD=${list.length ? list.join(", ") : "<空>"}（请先 checkout 发布 tag 再发布）`;
}

/** 校验 OTP 格式（6 位数字）；未提供返回 null（是否需要由 validatePublishAuth 判断） */
export function validateOtp(otp) {
  if (otp === undefined || otp === null || otp === "") return null;
  return /^\d{6}$/.test(String(otp).trim())
    ? null
    : "无效的 --otp：需为 6 位数字";
}

/** 发布鉴权：OTP 或 OIDC provenance 二选一；都缺失返回问题描述 */
export function validatePublishAuth({ otp, provenance } = {}) {
  if (provenance === true) return null;
  if (!otp) {
    return "缺少发布鉴权：请传 --otp <6 位数字>，或在 GitHub Actions OIDC 环境使用 --provenance";
  }
  return null;
}

/** provenance 只能在具备 GitHub Actions OIDC 的环境中使用（id-token: write） */
export function validateProvenanceEnv(env = {}) {
  if (env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) {
    return null;
  }
  return "--provenance 需要 GitHub Actions OIDC（缺少 ACTIONS_ID_TOKEN_REQUEST_URL / ACTIONS_ID_TOKEN_REQUEST_TOKEN，检查 workflow 的 id-token: write 权限）";
}
