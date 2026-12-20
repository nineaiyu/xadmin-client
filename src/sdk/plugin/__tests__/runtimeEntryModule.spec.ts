import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getLoadedRuntimeExtension,
  loadRuntimeExtension,
  reloadRuntimeExtension,
  resetRuntimeExtensions
} from "../runtime";
import { resolveRuntimeExtensionAssetUrl } from "../runtimeManifest";
import { buildManifest, mockResponse, sha256 } from "./runtimeTestUtils";

/**
 * 默认 `import(url)` 路径守护：不注入 `loadModule`，入口模块由真实的动态 import 加载。
 *
 * 浏览器模块映射按完整 URL 缓存模块实例，宿主资产又带一年 immutable 缓存：
 * 同版本重发内容后，若入口 URL 不变，reload 返回成功但页面仍跑旧模块。
 * 这里用 vitest 模块图的同款语义（查询串不同即不同模块实例）守护
 * 「入口 URL 带清单里的文件哈希」这一约定。
 */

const EXT_ID = "acme-live";
const VERSION = "1.0.0";
const EVAL_COUNTER = "__xadminRuntimeEntryEvalCount__";
/** 内容哈希查询串取 SHA-256 的前 16 位十六进制 */
const HASH_QUERY_LENGTH = 16;

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  ".."
);
/**
 * 真实入口模块的落脚点：必须是 vitest 文件白名单内（工作区）且被 git 忽略的位置，
 * 默认 import() 才能加载到；系统临时目录不在白名单内，会被模块图拒绝。
 */
const ENTRY_ROOT_REL = "node_modules/.cache/xadmin-runtime-entry-spec";
const ENTRY_ROOT = path.join(CLIENT_ROOT, ENTRY_ROOT_REL);

type CounterHost = typeof globalThis & { [EVAL_COUNTER]?: number };

let workRoot = "";
let workRootRel = "";

/** 在临时目录写一个真实可被 import() 的入口模块；返回其 SHA-256（同版本同路径可覆盖重写） */
function writeEntrySource(label: string): string {
  const source = [
    'import { defineExtension } from "@xadmin-io/sdk";',
    `globalThis.${EVAL_COUNTER} = (globalThis.${EVAL_COUNTER} || 0) + 1;`,
    `export default defineExtension({ id: "${EXT_ID}", version: "${VERSION}", name: ${JSON.stringify(label)} });`,
    ""
  ].join("\n");
  const dir = path.join(workRoot, "extensions", EXT_ID, VERSION);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "entry.js"), source, "utf8");
  return sha256(source);
}

/** 资源前缀取工作区相对 URL（以 `/` 开头，由 vitest 模块图按项目根解析） */
function baseUrlOf(): string {
  return `/${workRootRel}/extensions`;
}

function entryUrlOf(digest: string): string {
  const url = resolveRuntimeExtensionAssetUrl(
    baseUrlOf(),
    EXT_ID,
    VERSION,
    "entry.js"
  );
  return digest ? `${url}?v=${digest.slice(0, HASH_QUERY_LENGTH)}` : url;
}

/** 从磁盘读取字节的 fetch 桩：清单 files 哈希必须与磁盘内容真实一致才能通过校验 */
function createDiskFetch() {
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async input => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push(url);
    const file = path.join(CLIENT_ROOT, url.split("?")[0]!);
    return mockResponse(readFileSync(file, "utf8"));
  };
  return { fetchImpl, calls };
}

function manifestOf(digest?: string) {
  return buildManifest({
    id: EXT_ID,
    version: VERSION,
    ...(digest ? { files: { "entry.js": digest } } : {})
  });
}

function evalCount(): number {
  return (globalThis as CounterHost)[EVAL_COUNTER] ?? 0;
}

afterAll(() => {
  rmSync(ENTRY_ROOT, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")(
  "runtime 扩展入口经默认 import(url) 加载（不注入 loadModule）",
  () => {
    beforeEach(() => {
      resetRuntimeExtensions();
      // 每个用例独立目录：模块图按 URL 缓存实例，目录唯一才不会与其它用例 / 运行互相命中
      mkdirSync(ENTRY_ROOT, { recursive: true });
      workRoot = mkdtempSync(path.join(ENTRY_ROOT, "entry-"));
      workRootRel = `${ENTRY_ROOT_REL}/${path.basename(workRoot)}`;
      delete (globalThis as CounterHost)[EVAL_COUNTER];
    });

    afterEach(() => {
      resetRuntimeExtensions();
      delete (globalThis as CounterHost)[EVAL_COUNTER];
      if (workRoot) rmSync(workRoot, { recursive: true, force: true });
    });

    it("入口 URL 带清单里的文件哈希查询串，回退 URL import 时校验 fetch 与 import 共用同一 URL", async () => {
      const digest = writeEntrySource("first");
      const fetchMock = createDiskFetch();
      const before = evalCount();

      const result = await loadRuntimeExtension(manifestOf(digest), {
        baseUrl: baseUrlOf(),
        fetchImpl: fetchMock.fetchImpl
      });

      expect(result.ok, result.error).toBe(true);
      // 校验和阶段只拉取入口一次，地址即 import() 使用的地址
      expect(fetchMock.calls).toEqual([entryUrlOf(digest)]);
      expect(
        fetchMock.calls[0]!.endsWith(
          `/entry.js?v=${digest.slice(0, HASH_QUERY_LENGTH)}`
        )
      ).toBe(true);
      // 入口确实被默认 import() 求值并注册
      expect(getLoadedRuntimeExtension(EXT_ID)?.definition.name).toBe("first");
      expect(evalCount()).toBe(before + 1);
    });

    it("同版本重发且入口内容变化：哈希查询串随之变化，默认 import() 取到重新求值的新模块", async () => {
      const firstDigest = writeEntrySource("first");
      const fetchMock = createDiskFetch();
      expect(
        (
          await loadRuntimeExtension(manifestOf(firstDigest), {
            baseUrl: baseUrlOf(),
            fetchImpl: fetchMock.fetchImpl
          })
        ).ok
      ).toBe(true);
      const firstUrl = fetchMock.calls[0]!;
      const loadedFirst = evalCount();

      // 同版本、同路径覆盖入口文件：只有清单 files 里的哈希能反映内容已变
      const secondDigest = writeEntrySource("second");
      expect(secondDigest).not.toBe(firstDigest);
      fetchMock.calls.length = 0;
      const reload = await reloadRuntimeExtension(EXT_ID, {
        manifest: manifestOf(secondDigest),
        baseUrl: baseUrlOf(),
        fetchImpl: fetchMock.fetchImpl
      });

      expect(reload.ok, reload.error).toBe(true);
      expect(reload.version).toBe(VERSION);
      const reloadUrl = fetchMock.calls.find(url => url.includes("/entry.js"));
      expect(reloadUrl).toBe(entryUrlOf(secondDigest));
      expect(reloadUrl).not.toBe(firstUrl);
      // 页面拿到的是新模块，而不是模块映射里按旧 URL 缓存的旧实例
      expect(getLoadedRuntimeExtension(EXT_ID)?.definition.name).toBe("second");
      expect(evalCount()).toBe(loadedFirst + 1);
    });

    it("内容未变（哈希不变）时同版本 reload 使用同一 URL，复用模块实例不重复求值", async () => {
      const digest = writeEntrySource("stable");
      const fetchMock = createDiskFetch();
      expect(
        (
          await loadRuntimeExtension(manifestOf(digest), {
            baseUrl: baseUrlOf(),
            fetchImpl: fetchMock.fetchImpl
          })
        ).ok
      ).toBe(true);
      const loaded = evalCount();
      fetchMock.calls.length = 0;

      const reload = await reloadRuntimeExtension(EXT_ID, {
        manifest: manifestOf(digest),
        baseUrl: baseUrlOf(),
        fetchImpl: fetchMock.fetchImpl
      });

      expect(reload.ok, reload.error).toBe(true);
      expect(fetchMock.calls.find(url => url.includes("/entry.js"))).toBe(
        entryUrlOf(digest)
      );
      expect(evalCount()).toBe(loaded);
    });

    it("清单未提供入口哈希时入口 URL 不带查询串（此时同版本内容更新不会被感知）", async () => {
      writeEntrySource("no-hash");
      const fetchMock = createDiskFetch();
      const before = evalCount();

      const result = await loadRuntimeExtension(manifestOf(), {
        baseUrl: baseUrlOf(),
        fetchImpl: fetchMock.fetchImpl,
        verifyChecksums: false
      });

      expect(result.ok, result.error).toBe(true);
      expect(fetchMock.calls).toEqual([]);
      expect(getLoadedRuntimeExtension(EXT_ID)?.definition.name).toBe(
        "no-hash"
      );
      expect(evalCount()).toBe(before + 1);
    });
  }
);
