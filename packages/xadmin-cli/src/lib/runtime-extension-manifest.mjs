// runtime 扩展清单校验、规范化 JSON 与 Ed25519 签名辅助模块。
//
// 规范化 JSON 需与宿主服务端 `extensions_trust.canonical_signature_payload` 的
// Python 序列化逐字节一致：
//   json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
// 因此这里按 Unicode 码点排序 key，并自行实现与 Python 对齐的字符串转义。
import crypto from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export const MANIFEST_FILENAME = "xadmin.extension.json";
export const ID_PATTERN = /^[a-z][a-z0-9_-]*$/;
export const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const MANIFEST_FIELDS = new Set([
  "schemaVersion",
  "id",
  "name",
  "version",
  "host",
  "sdk",
  "entry",
  "styles",
  "locales",
  "files",
  "signature"
]);

export function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 安全相对路径（与宿主清单校验口径一致）：无绝对路径 / 穿越 / 反斜杠 / 查询串 */
export function isSafeRelativePath(value) {
  if (typeof value !== "string" || value.length === 0) return false;
  if (value !== value.trim()) return false;
  if (value.startsWith("/") || value.includes("\\")) return false;
  if (value.includes("//") || value.includes("?") || value.includes("#")) {
    return false;
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  return value
    .split("/")
    .every(segment => segment !== "" && segment !== "." && segment !== "..");
}

export function readJsonFile(filePath, label) {
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    throw new Error(`未找到${label}：${filePath}`);
  }
  let raw;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (error) {
    throw new Error(`${label}读取失败（${filePath}）：${errorMessage(error)}`);
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `${label}不是合法 JSON（${filePath}）：${errorMessage(error)}`
    );
  }
}

function validateStyles(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error("扩展清单 styles 必须是数组");
  return value.map((item, index) => {
    if (!isSafeRelativePath(item)) {
      throw new Error(
        `扩展清单 styles[${index}] 必须是安全的相对路径：${String(item)}`
      );
    }
    return item;
  });
}

function validateLocales(value) {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) throw new Error("扩展清单 locales 必须是对象");
  const locales = {};
  for (const [locale, relPath] of Object.entries(value)) {
    if (locale.trim() === "") throw new Error("扩展清单 locales 键不能为空");
    if (!isSafeRelativePath(relPath)) {
      throw new Error(
        `扩展清单 locales.${locale} 必须是安全的相对路径：${String(relPath)}`
      );
    }
    locales[locale] = relPath;
  }
  return locales;
}

/** 校验并归一化源码清单；旧 files / signature 不继承 */
export function normalizeSourceManifest(raw, manifestPath) {
  if (!isPlainObject(raw)) {
    throw new Error(`扩展清单必须是 JSON 对象：${manifestPath}`);
  }
  for (const key of Object.keys(raw)) {
    if (!MANIFEST_FIELDS.has(key)) {
      throw new Error(`扩展清单包含未知字段 ${key}：${manifestPath}`);
    }
  }
  if (raw.schemaVersion !== 1) {
    throw new Error(`扩展清单 schemaVersion 必须为 1：${manifestPath}`);
  }
  if (typeof raw.id !== "string" || !ID_PATTERN.test(raw.id)) {
    throw new Error(
      `扩展清单 id 不合法（需匹配 ${ID_PATTERN}）：${String(raw.id)}`
    );
  }
  if (typeof raw.name !== "string" || raw.name.trim() === "") {
    throw new Error("扩展清单 name 不能为空");
  }
  if (typeof raw.version !== "string" || !VERSION_PATTERN.test(raw.version)) {
    throw new Error(
      `扩展清单 version 不合法（需为 x.y.z）：${String(raw.version)}`
    );
  }
  if (raw.host !== undefined && typeof raw.host !== "string") {
    throw new Error("扩展清单 host 必须是字符串");
  }
  if (raw.sdk !== undefined && typeof raw.sdk !== "string") {
    throw new Error("扩展清单 sdk 必须是字符串");
  }
  if (!isSafeRelativePath(raw.entry)) {
    throw new Error(
      `扩展清单 entry 必须是安全的相对路径：${String(raw.entry)}`
    );
  }
  const manifest = {
    schemaVersion: 1,
    id: raw.id,
    name: raw.name,
    version: raw.version
  };
  if (raw.host !== undefined) manifest.host = raw.host;
  if (raw.sdk !== undefined) manifest.sdk = raw.sdk;
  manifest.entry = raw.entry;
  const styles = validateStyles(raw.styles);
  if (styles !== undefined) manifest.styles = styles;
  const locales = validateLocales(raw.locales);
  if (locales !== undefined) manifest.locales = locales;
  return manifest;
}

/** 按 Unicode 码点比较（与 Python sort_keys 一致，避免 UTF-16 代理项顺序偏差） */
function compareCodePoints(left, right) {
  const a = Array.from(left, ch => ch.codePointAt(0) ?? 0);
  const b = Array.from(right, ch => ch.codePointAt(0) ?? 0);
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return a.length - b.length;
}

/** 与 Python json.dumps(ensure_ascii=False) 对齐的字符串转义 */
function escapeCanonicalString(value) {
  let out = '"';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\b") out += "\\b";
    else if (ch === "\f") out += "\\f";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += ch;
  }
  return `${out}"`;
}

/**
 * 规范化 JSON：递归按 key 排序、无空格分隔、非 ASCII 不转义，
 * 与宿主 `canonical_signature_payload` 的 Python 序列化逐字节一致。
 */
export function canonicalJson(value) {
  if (value === null) return "null";
  if (typeof value === "string") return escapeCanonicalString(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error("规范化 JSON 不支持非有限数字");
    }
    return JSON.stringify(value);
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) {
    return `[${value.map(item => canonicalJson(item)).join(",")}]`;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value)
      .filter(key => value[key] !== undefined)
      .sort(compareCodePoints);
    const body = keys
      .map(key => `${escapeCanonicalString(key)}:${canonicalJson(value[key])}`)
      .join(",");
    return `{${body}}`;
  }
  throw new Error(`规范化 JSON 不支持的类型：${typeof value}`);
}

/** 签名输入：去除 signature 字段后的规范化 JSON UTF-8 字节 */
export function createSignaturePayload(manifest) {
  const { signature: _signature, ...payload } = manifest;
  return Buffer.from(canonicalJson(payload), "utf8");
}

/** 加载 Ed25519 PKCS8 私钥并解析 keyId（缺省取私钥文件名去扩展名） */
export function loadSigningKey(options) {
  if (!options.signKeyPath) {
    if (options.keyId) throw new Error("--key-id 需要与 --sign-key 一起使用");
    return null;
  }
  const keyPath = path.resolve(options.signKeyPath);
  if (!existsSync(keyPath) || !statSync(keyPath).isFile()) {
    throw new Error(`签名私钥不存在：${keyPath}`);
  }
  let privateKey;
  try {
    privateKey = crypto.createPrivateKey({
      key: readFileSync(keyPath, "utf8"),
      format: "pem"
    });
  } catch (error) {
    throw new Error(
      `签名私钥不合法（需要 Ed25519 PKCS8 PEM）：${errorMessage(error)}`
    );
  }
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new Error(
      `签名私钥必须是 Ed25519 密钥，当前为 ${String(privateKey.asymmetricKeyType)}`
    );
  }
  const keyId = options.keyId ?? path.parse(keyPath).name;
  if (typeof keyId !== "string" || keyId.trim() === "") {
    throw new Error("无法从私钥文件名推导 keyId，请使用 --key-id 显式指定");
  }
  return { privateKey, keyId };
}

/** 在清单末尾追加宿主约定的 Ed25519 signature 字段 */
export function signManifest(manifest, signingKey) {
  const value = crypto
    .sign(null, createSignaturePayload(manifest), signingKey.privateKey)
    .toString("base64");
  return {
    ...manifest,
    signature: { algorithm: "ed25519", keyId: signingKey.keyId, value }
  };
}
