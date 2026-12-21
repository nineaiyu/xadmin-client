// npm 发布安全策略（publish-sdk.mjs / publish-cli.mjs 共用，纯函数便于单测）。
//
// 约束：
//   - npm 发布 tag 必须使用包专属前缀（@xadmin-io/sdk → npm-sdk-v，
//     @xadmin-io/cli → npm-cli-v），且为 `<prefix><package.json version>`；
//     平台发布 tag `vX.Y.Z` / 裸 `X.Y.Z` / 其他包前缀一律不能用于 npm 发布；
//   - 仅允许从 git tag 触发发布（github.ref_type == 'tag'），且
//     `git tag --points-at HEAD` 必须包含该包专属发布 tag（防止任意分支 dispatch 误发）；
//   - npm dist-tag 只允许白名单取值，避免任意 ref 发布到意外标签；
//   - registry 主机默认只允许 npm 公共仓（仅 https）或本机回环（本地 dry-run / 桩测试）；
//     自建 registry 主机必须显式开启 `allowPrivateRegistry`（CLI `--allow-private-registry`，
//     workflow 仅在仓库 secret `XADMIN_NPM_REGISTRY_URL` 非空时传入）且仅允许 https；
//     未开启时任意外部主机一律拒绝（validateRegistryHost）；
//   - npm 公共仓发布必须启用 GitHub Actions OIDC provenance（--provenance），不允许显式关闭；
//     自建 registry 若不支持 OIDC provenance，允许显式 `--no-provenance` 关闭并在摘要中标注，
//     鉴权改用 token（环境变量 `XADMIN_NPM_PUBLISH_TOKEN`），不要求 OTP / OIDC；
//   - 本机回环 / 非 npmjs registry 兼容一次性 OTP（--otp，6 位数字）或 token 鉴权；
//     provenance 需要 workflow 的 `id-token: write` 与能匹配仓库的 package.json `repository` 字段；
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

/**
 * npm 包发布 tag 的专属前缀（按包名映射，新增 npm 包需在此显式登记）。
 * 平台发布 tag 仍是 `vX.Y.Z`；npm 发布 tag 为 `<prefix><version>`，两者互不冲突。
 */
export const RELEASE_TAG_PREFIX_BY_PACKAGE = Object.freeze({
  "@xadmin-io/sdk": "npm-sdk-v",
  "@xadmin-io/cli": "npm-cli-v"
});

/** 返回包名对应的 npm 发布 tag 专属前缀；未登记的包返回 null */
export function releaseTagPrefixFor(packageName) {
  const name = typeof packageName === "string" ? packageName.trim() : "";
  return Object.prototype.hasOwnProperty.call(
    RELEASE_TAG_PREFIX_BY_PACKAGE,
    name
  )
    ? RELEASE_TAG_PREFIX_BY_PACKAGE[name]
    : null;
}

/** 唯一默认允许真实发布的目标 registry 主机（npm 公共仓） */
export const NPM_PUBLIC_REGISTRY_HOST = "registry.npmjs.org";

/** 自建 npm registry 的仓库 secrets 名称（只列名称；值只存在于 secrets / 环境变量） */
export const PRIVATE_REGISTRY_URL_ENV = "XADMIN_NPM_REGISTRY_URL";
export const PRIVATE_REGISTRY_TOKEN_ENV = "XADMIN_NPM_PUBLISH_TOKEN";

/** 本机回环主机：只用于 dry-run / 本地桩 registry 测试，不可能把令牌发往外部 */
const LOOPBACK_HOST_PATTERNS = [
  /^localhost$/i,
  /^127(?:\.\d{1,3}){3}$/,
  /^\[::1\]$/
];

function isLoopbackHostname(hostname) {
  return LOOPBACK_HOST_PATTERNS.some(pattern => pattern.test(hostname));
}

/** 判断 registry 主机是否 npm 公共仓 */
export function isNpmPublicRegistryHost(hostname) {
  return String(hostname ?? "") === NPM_PUBLIC_REGISTRY_HOST;
}

/**
 * 归类 registry 目标：`npmjs`（npm 公共仓）/ `loopback`（本机回环）/ `private`（自建）/ `unknown`。
 * 入参取 URL 的 `hostname`（或带 `hostname` 的对象）。
 */
export function resolveRegistryKind(target) {
  const hostname = String(target?.hostname ?? "");
  if (!hostname) return "unknown";
  if (isNpmPublicRegistryHost(hostname)) return "npmjs";
  if (isLoopbackHostname(hostname)) return "loopback";
  return "private";
}

/**
 * 校验 registry 目标是否在主机白名单内：
 * - npm 公共仓（`registry.npmjs.org`）：仅 https；
 * - 本机回环地址（`localhost` / `127.0.0.0/8` / `[::1]`）：仅用于 dry-run / 本地桩测试；
 * - 自建 registry：仅当显式 `allowPrivateRegistry: true` 时放行，且必须 https（禁止明文降级）。
 * 入参取 URL 的 `protocol` / `hostname`；合法返回 null，否则返回可直接展示的问题描述。
 * 目的：发布令牌会写进临时 `.npmrc` 的认证行并随 `npm publish` 发往该主机，
 * 不能允许任意主机（否则凭据可被导向外部）。
 */
export function validateRegistryHost(target, options = {}) {
  const protocol = String(target?.protocol ?? "");
  const hostname = String(target?.hostname ?? "");
  const allowPrivateRegistry = options.allowPrivateRegistry === true;
  if (isNpmPublicRegistryHost(hostname)) {
    if (protocol !== "https:") {
      return `registry 主机 ${hostname} 仅允许 https（当前 ${protocol || "<空>"}），拒绝明文降级`;
    }
    return null;
  }
  if (isLoopbackHostname(hostname)) {
    return null;
  }
  if (allowPrivateRegistry) {
    if (protocol !== "https:") {
      return `自建 registry 主机 ${hostname || "<空>"} 仅允许 https（当前 ${protocol || "<空>"}），拒绝明文降级`;
    }
    return null;
  }
  return `registry 主机不在白名单内：${hostname || "<空>"}（仅允许 ${NPM_PUBLIC_REGISTRY_HOST}；本机回环地址只用于 dry-run / 本地桩测试；自建 registry 需显式 --allow-private-registry 且仅允许 https）`;
}

/**
 * 校验并规范化 registry 地址：必须为带 http/https 协议的完整 URL、不得内嵌凭据，
 * 主机通过 `validateRegistryHost(target, options)` 白名单校验，路径统一补尾斜杠。
 * 返回 `{ registry, problem }`；合法时 problem 为 null，非法时 registry 保留去空白原值。
 */
export function validateRegistryUrl(registry, options = {}) {
  const value = String(registry ?? "").trim();
  if (!value) return { registry: "", problem: "registry 不能为空" };
  let url;
  try {
    url = new URL(value);
  } catch {
    return {
      registry: value,
      problem: `无效的 registry 地址：${value}（需为 http:// 或 https:// 开头的完整 URL）`
    };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return {
      registry: value,
      problem: `无效的 registry 地址：${value}（仅支持 http:// 或 https:// 协议）`
    };
  }
  if (url.username || url.password) {
    return {
      registry: value,
      problem: `无效的 registry 地址：${value}（不能包含用户名 / 口令，凭据只通过环境变量与临时 .npmrc 提供）`
    };
  }
  const hostProblem = validateRegistryHost(url, options);
  if (hostProblem) return { registry: value, problem: hostProblem };
  if (!url.pathname.endsWith("/")) url.pathname = `${url.pathname}/`;
  return { registry: url.toString(), problem: null };
}

/**
 * provenance 策略：
 * - npm 公共仓必须启用 `--provenance`，显式 `--no-provenance` 一律拒绝；
 * - 自建 / 回环 registry 支持显式关闭（`--no-provenance`）并返回可写入摘要的 reason，
 *   但显式 `--provenance` 开启时仍返回 enabled。
 * 返回 `{ enabled, required, reason, problem }`。
 */
export function resolveProvenancePolicy({
  target,
  provenance,
  noProvenance
} = {}) {
  if (provenance === true && noProvenance === true) {
    return {
      enabled: false,
      required: false,
      reason: "conflicting-flags",
      problem: "--provenance 与 --no-provenance 不能同时使用"
    };
  }
  const kind = resolveRegistryKind(target);
  if (kind === "npmjs") {
    if (noProvenance === true) {
      return {
        enabled: false,
        required: true,
        reason: "npmjs-provenance-required",
        problem:
          "npm 公共仓 registry.npmjs.org 不允许关闭 --provenance（公网 provenance 必开）"
      };
    }
    if (provenance !== true) {
      return {
        enabled: false,
        required: true,
        reason: "npmjs-provenance-required",
        problem:
          "发布到 npm 公共仓必须启用 --provenance（GitHub Actions OIDC provenance；自建 registry 请显式传 --allow-private-registry 与 --no-provenance）"
      };
    }
    return {
      enabled: true,
      required: true,
      reason: "npmjs-required",
      problem: null
    };
  }
  if (provenance === true) {
    return {
      enabled: true,
      required: false,
      reason: "explicit-enabled",
      problem: null
    };
  }
  return {
    enabled: false,
    required: false,
    reason:
      noProvenance === true
        ? "explicitly-disabled-self-hosted"
        : "disabled-non-npmjs-registry",
    problem: null
  };
}

/**
 * 读取发布凭据（不回显）：
 * - 自建 registry（private）：优先 `XADMIN_NPM_PUBLISH_TOKEN`，其次显式注入的 `NODE_AUTH_TOKEN`；
 *   不回退到 `NPM_TOKEN`，避免 npmjs 令牌被发送到自建主机；
 * - npmjs / 回环 / 默认：`NPM_TOKEN` 优先，其次 `NODE_AUTH_TOKEN`，最后兼容 `XADMIN_NPM_PUBLISH_TOKEN`。
 */
export function resolveRegistryToken(env = {}, options = {}) {
  const read = key => (typeof env?.[key] === "string" ? env[key].trim() : "");
  const privateToken = read(PRIVATE_REGISTRY_TOKEN_ENV);
  if (options.registryKind === "private") {
    return privateToken || read("NODE_AUTH_TOKEN");
  }
  return read("NPM_TOKEN") || read("NODE_AUTH_TOKEN") || privateToken;
}

function registeredReleaseTagHint() {
  return Object.entries(RELEASE_TAG_PREFIX_BY_PACKAGE)
    .map(([name, prefix]) => `${name} → ${prefix}vX.Y.Z`)
    .join("，");
}

/** 计算包版本对应的 npm 发布 tag（`<prefix><version>`）；包未登记或版本缺失返回 null */
export function expectedReleaseTag(packageName, version) {
  const prefix = releaseTagPrefixFor(packageName);
  const value = typeof version === "string" ? version.trim() : "";
  return prefix && value ? `${prefix}${value}` : null;
}

/**
 * 校验显式传入的 tag 前缀（workflow `--tag-prefix`）是否与 manifest 包名匹配；
 * 合法返回 null，否则返回可直接展示的问题描述。
 */
export function validateReleaseTagPrefix(tagPrefix, packageName) {
  const name = typeof packageName === "string" ? packageName.trim() : "";
  const expectedPrefix = releaseTagPrefixFor(name);
  if (!expectedPrefix) {
    return `无法校验 npm 发布 tag 前缀：包 ${name || "<空>"} 未登记专属前缀（已登记：${registeredReleaseTagHint()}）`;
  }
  const given = typeof tagPrefix === "string" ? tagPrefix.trim() : "";
  if (!given) {
    return `缺少 npm 发布 tag 前缀：包 ${name} 要求传 --tag-prefix ${expectedPrefix}`;
  }
  if (given !== expectedPrefix) {
    return `npm 发布 tag 前缀与包名不匹配：--tag-prefix=${given}，包 ${name} 要求 ${expectedPrefix}（已登记：${registeredReleaseTagHint()}）`;
  }
  return null;
}

/** 校验 npm dist-tag；合法返回 null，否则返回可直接展示的问题描述 */
export function validateDistTag(tag) {
  const value = typeof tag === "string" ? tag.trim() : "";
  if (!value) return `无效的 dist-tag：${tag}`;
  if (!DIST_TAG_WHITELIST.includes(value)) {
    return `dist-tag 不在白名单内：${value}（允许：${DIST_TAG_WHITELIST.join(" / ")}）`;
  }
  return null;
}

/**
 * 通用标签归一化：去掉开头的 v 前缀，返回版本字符串。
 * 仅用于展示或非发布语境；npm 发布校验必须使用 validateReleaseTag /
 * validateTagPointsAtHead 的专属前缀规则，不得用本函数放行裸 vX.Y.Z。
 */
export function normalizeReleaseTag(tag) {
  return String(tag ?? "")
    .trim()
    .replace(/^v/i, "");
}

/** 校验发布 tag 符合包专属前缀且与包版本一致；合法返回 null，否则返回问题描述 */
export function validateReleaseTag(releaseTag, version, packageName) {
  const raw = typeof releaseTag === "string" ? releaseTag.trim() : "";
  const name = typeof packageName === "string" ? packageName.trim() : "";
  const versionValue = typeof version === "string" ? version.trim() : "";
  const prefix = releaseTagPrefixFor(name);
  if (!prefix) {
    return `无法确定 npm 发布 tag 规则：包 ${name || "<空>"} 未登记专属前缀（已登记：${registeredReleaseTagHint()}）`;
  }
  if (!versionValue) {
    return `无法校验 npm 发布 tag：包 ${name} 缺少 package.json version（要求 ${prefix}vX.Y.Z）`;
  }
  const expected = `${prefix}${versionValue}`;
  if (!raw) {
    return `缺少发布 tag：请传 --release-tag ${expected}（${name} 的 npm 发布 tag 必须带专属前缀 ${prefix}，并与 package.json version 一致）`;
  }
  if (raw === expected) return null;
  if (raw.startsWith(prefix)) {
    return `发布 tag 与包版本不一致：tag=${raw} version=${versionValue}（${name} 要求 ${expected}）`;
  }
  const otherEntry = Object.entries(RELEASE_TAG_PREFIX_BY_PACKAGE).find(
    ([otherName, otherPrefix]) =>
      otherName !== name && raw.startsWith(otherPrefix)
  );
  if (otherEntry) {
    return `npm 发布 tag 使用了其他包的前缀 ${otherEntry[1]}：收到 ${raw}，${name} 只能使用专属前缀 ${prefix}（要求 ${expected}）`;
  }
  return `npm 发布 tag 缺少包专属前缀 ${prefix}：收到 ${raw}，${name}@${versionValue} 要求 ${expected}（裸 vX.Y.Z / X.Y.Z 只用于平台发布，不能用于 npm 发布）`;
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

/** 校验 HEAD 上存在包专属发布 tag（`<prefix><version>`）；缺失返回问题描述 */
export function validateTagPointsAtHead(tags, version, packageName) {
  const list = (Array.isArray(tags) ? tags : [])
    .map(tag => String(tag).trim())
    .filter(Boolean);
  const name = typeof packageName === "string" ? packageName.trim() : "";
  const versionValue = typeof version === "string" ? version.trim() : "";
  const prefix = releaseTagPrefixFor(name);
  if (!prefix) {
    return `无法校验 HEAD 上的 npm 发布 tag：包 ${name || "<空>"} 未登记专属前缀（已登记：${registeredReleaseTagHint()}）`;
  }
  if (!versionValue) {
    return "无法校验 HEAD 上的 git tag：缺少 package.json version";
  }
  const expected = `${prefix}${versionValue}`;
  if (list.includes(expected)) return null;
  return `HEAD 上没有包专属 npm 发布 tag：期望 ${expected}（包 ${name}，version=${versionValue}），git tag --points-at HEAD=${list.length ? list.join(", ") : "<空>"}（请先 checkout 对应 npm 发布 tag 再发布）`;
}

/** 校验 OTP 格式（6 位数字）；未提供返回 null（是否需要由 validatePublishAuth 判断） */
export function validateOtp(otp) {
  if (otp === undefined || otp === null || otp === "") return null;
  return /^\d{6}$/.test(String(otp).trim())
    ? null
    : "无效的 --otp：需为 6 位数字";
}

/**
 * 发布鉴权：
 * - provenance 开启直接通过；
 * - 自建 / 本机回环 registry 使用 token 鉴权即可（不强制 OTP / OIDC，token 是否存在由发布流程校验）；
 * - npmjs 默认仍要求 OTP 或 provenance（provenance 是否必开由 resolveProvenancePolicy 判定）。
 */
export function validatePublishAuth({ otp, provenance, registryKind } = {}) {
  if (provenance === true) return null;
  if (registryKind === "private" || registryKind === "loopback") return null;
  if (!otp) {
    return "缺少发布鉴权：请传 --otp <6 位数字>，或在 GitHub Actions OIDC 环境使用 --provenance（自建 registry 使用 token：XADMIN_NPM_PUBLISH_TOKEN）";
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
