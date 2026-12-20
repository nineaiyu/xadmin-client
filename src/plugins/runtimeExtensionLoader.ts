import {
  createRuntimeExtensionCancelScope,
  messageOf,
  peekManifestString
} from "@/sdk/plugin/runtimeLoader";
import {
  loadRuntimeExtension,
  unloadRuntimeExtension
} from "@/sdk/plugin/runtime";
import {
  RUNTIME_EXTENSION_ERROR_CODES,
  parseRuntimeExtensionManifest
} from "@/sdk/plugin/runtimeManifest";
import type {
  RuntimeExtensionLoadOptions,
  RuntimeExtensionManifest
} from "@/sdk/plugin/runtimeManifest";
import { replaceRuntimeExtensionLocales } from "./i18n";
import { prepareRuntimeExtensionLocales } from "./runtimeExtensionLocales";

/** 单个 runtime 扩展在本页的加载结果（只读快照） */
export interface RuntimeExtensionLoadState {
  id: string;
  version: string;
  /** loaded：已加载并生效；failed：加载失败（原因见 code / error） */
  status: "loaded" | "failed";
  /** 失败时的协议错误码（`XADM-EXT-*`）；清单非法等拿不到错误码时缺省 */
  code?: string;
  /** 失败原因 */
  error?: string;
}

const UNKNOWN_EXTENSION_ID = "<unknown>";

/**
 * 加载索引中的一个扩展条目：清单校验 → 词条预取并校验 → 加载入口 → 原子替换词条。
 *
 * 词条预取失败时不加载扩展；提交后词条替换失败时回滚该扩展加载，不留下半成品。
 * 任一阶段失败只告警并经 `onSettled` 上报失败原因，不向顶层抛错，也不影响其它扩展；
 * 初始化被重置 / 取消时不上报（结果已丢弃）。
 */
export async function loadIndexedRuntimeExtension(
  raw: unknown,
  options: RuntimeExtensionLoadOptions,
  baseUrl: string,
  onSettled: (state: RuntimeExtensionLoadState) => void
): Promise<void> {
  let manifest: RuntimeExtensionManifest;
  try {
    manifest = parseRuntimeExtensionManifest(raw);
  } catch (error) {
    console.warn("[runtime-extensions] 扩展清单非法，已跳过：", error);
    onSettled({
      id: peekManifestString(raw, "id") || UNKNOWN_EXTENSION_ID,
      version: peekManifestString(raw, "version"),
      status: "failed",
      error: messageOf(error)
    });
    return;
  }
  const reportFailure = (state: { code?: string; error?: string }): void => {
    onSettled({
      id: manifest.id,
      version: manifest.version,
      status: "failed",
      ...state
    });
  };
  const scope = createRuntimeExtensionCancelScope(manifest.id, options.signal);
  const localeOptions = {
    ...options,
    baseUrl,
    isCancelled: scope.isCancelled,
    signal: scope.signal
  };
  try {
    const preparedLocales = await prepareRuntimeExtensionLocales(
      manifest,
      localeOptions
    );
    if (scope.isCancelled()) return;
    if (preparedLocales === null) {
      console.warn(
        `[runtime-extensions] 扩展词条加载失败，已跳过该扩展：${manifest.id}`
      );
      reportFailure({
        code: RUNTIME_EXTENSION_ERROR_CODES.moduleLoadFailed,
        error: "扩展词条加载失败（清单 locales 声明的词条未能拉取或校验）"
      });
      return;
    }
    const result = await loadRuntimeExtension(manifest, options);
    if (scope.isCancelled() || result.cancelled) return;
    if (!result.ok) {
      console.warn(
        `[runtime-extensions] 扩展加载失败：${result.id || "<unknown>"}` +
          `（${result.code ?? "unknown"}）${result.error ?? ""}`
      );
      reportFailure({ code: result.code, error: result.error });
      return;
    }
    try {
      replaceRuntimeExtensionLocales(manifest.id, preparedLocales);
    } catch (error) {
      console.warn(
        `[runtime-extensions] 扩展 ${manifest.id} 的词条注册失败，已回滚该扩展加载：`,
        error
      );
      unloadRuntimeExtension(manifest.id);
      reportFailure({
        error: `词条注册失败，已回滚该扩展加载：${messageOf(error)}`
      });
      return;
    }
    onSettled({ id: manifest.id, version: manifest.version, status: "loaded" });
  } catch (error) {
    if (scope.isCancelled()) return;
    console.warn("[runtime-extensions] 扩展加载异常，已跳过：", error);
    reportFailure({ error: messageOf(error) });
  } finally {
    scope.dispose();
  }
}
