/**
 * 简化 semver 版本与范围判断（零依赖，仅覆盖扩展清单约定写法）。
 *
 * 支持：精确版本、`^x` / `^x.y` / `^x.y.z`、`~x` / `~x.y` / `~x.y.z`、
 * `>=` / `>` / `<=` / `<` / `=`，比较器可用逗号或空白分隔，`||` 表示或；
 * 空范围表示不约束。无法解析的版本或范围一律按「不满足」处理。
 */

/**
 * 解析宿主默认版本：优先构建期注入的全局常量 `__XADMIN_HOST_VERSION__`
 * （vite.config.ts 的 define，来源 XADMIN_HOST_VERSION 环境变量或 package.json
 * 的 version）；未注入时（如单测 / 非 Vite 环境）回退 `VITE_APP_VERSION`，
 * 最后回退 "0.0.0"，避免宿主升级后默认兼容判断随硬编码漂移。
 */
export function resolveRuntimeExtensionHostVersion(
  injected: string | undefined = typeof __XADMIN_HOST_VERSION__ !== "undefined"
    ? __XADMIN_HOST_VERSION__
    : undefined,
  envVersion: string | undefined = import.meta.env.VITE_APP_VERSION
): string {
  if (typeof injected === "string" && injected.trim() !== "") {
    return injected.trim();
  }
  if (typeof envVersion === "string" && envVersion.trim() !== "") {
    return envVersion.trim();
  }
  return "0.0.0";
}

/** 宿主默认版本（构建期注入，可由 options.hostVersion 覆盖） */
export const DEFAULT_RUNTIME_EXTENSION_HOST_VERSION =
  resolveRuntimeExtensionHostVersion();

interface PartialVersion {
  major: number;
  minor: number;
  patch: number;
  /** 显式写出的数字段数（1 = major，2 = major.minor，3 = 完整三段） */
  parts: 1 | 2 | 3;
}

const VERSION_PATTERN =
  /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function parsePartialVersion(raw: string): PartialVersion | null {
  const match = VERSION_PATTERN.exec(raw.trim());
  if (!match) return null;
  const major = Number(match[1]);
  const minor = match[2] === undefined ? 0 : Number(match[2]);
  const patch = match[3] === undefined ? 0 : Number(match[3]);
  if (![major, minor, patch].every(Number.isSafeInteger)) return null;
  const parts: 1 | 2 | 3 =
    match[3] !== undefined ? 3 : match[2] !== undefined ? 2 : 1;
  return { major, minor, patch, parts };
}

function compareTuple(
  a: Pick<PartialVersion, "major" | "minor" | "patch">,
  b: Pick<PartialVersion, "major" | "minor" | "patch">
): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

type Comparator = (version: PartialVersion) => boolean;

function caretUpper(version: PartialVersion): PartialVersion {
  if (version.major > 0) {
    return { major: version.major + 1, minor: 0, patch: 0, parts: 3 };
  }
  if (version.parts === 1) {
    return { major: 1, minor: 0, patch: 0, parts: 3 };
  }
  if (version.minor > 0 || version.parts === 2) {
    return { major: 0, minor: version.minor + 1, patch: 0, parts: 3 };
  }
  return { major: 0, minor: 0, patch: version.patch + 1, parts: 3 };
}

function tildeUpper(version: PartialVersion): PartialVersion {
  if (version.parts === 1) {
    return { major: version.major + 1, minor: 0, patch: 0, parts: 3 };
  }
  return { major: version.major, minor: version.minor + 1, patch: 0, parts: 3 };
}

function parseComparatorToken(token: string): Comparator | null {
  let operator = "";
  let raw = token;
  for (const candidate of [">=", "<=", ">", "<", "=", "^", "~"]) {
    if (token.startsWith(candidate)) {
      operator = candidate;
      raw = token.slice(candidate.length);
      break;
    }
  }
  if (raw === "") return null;
  const version = parsePartialVersion(raw);
  if (!version) return null;
  switch (operator) {
    case "^": {
      const upper = caretUpper(version);
      return candidate =>
        compareTuple(candidate, version) >= 0 &&
        compareTuple(candidate, upper) < 0;
    }
    case "~": {
      const upper = tildeUpper(version);
      return candidate =>
        compareTuple(candidate, version) >= 0 &&
        compareTuple(candidate, upper) < 0;
    }
    case ">=":
      return candidate => compareTuple(candidate, version) >= 0;
    case ">":
      return candidate => compareTuple(candidate, version) > 0;
    case "<=":
      return candidate => compareTuple(candidate, version) <= 0;
    case "<":
      return candidate => compareTuple(candidate, version) < 0;
    default:
      return candidate => compareTuple(candidate, version) === 0;
  }
}

/**
 * 判断版本是否满足范围；空范围返回 true；版本或范围无法解析返回 false。
 */
export function satisfiesVersionRange(
  version: string,
  range: string | undefined
): boolean {
  const parsed = parsePartialVersion(version);
  if (!parsed) return false;
  const trimmed = (range ?? "").trim();
  if (trimmed === "") return true;
  return trimmed.split("||").some(alternative => {
    const tokens = alternative
      .replace(/,/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 0) return false;
    return tokens.every(token => {
      const comparator = parseComparatorToken(token);
      return comparator !== null && comparator(parsed);
    });
  });
}
