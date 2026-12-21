import { describe, expect, it, vi } from "vitest";
import type { DetailResult } from "@/api/types";
import type {
  MarketPluginVersion,
  MarketSourceItem
} from "@/api/system/pluginMarket";
import {
  collectCategories,
  detailOf,
  detailInstalledState,
  emptySourceForm,
  formatBytes,
  formatDateTime,
  initialOf,
  installedStateOf,
  invokeMarket,
  mergeMarketProblems,
  parseAllowedHosts,
  permissionDiff,
  pickDefaultVersion,
  problemsOf,
  serializeOfficialToggle,
  serializeSourceForm,
  shortDigest,
  sourceToForm,
  validateSourceForm
} from "../market";

const ok = <T>(data: T): DetailResult<T> => ({ code: 1000, detail: "", data });

const version = (
  patch: Partial<MarketPluginVersion> & { version: string }
): MarketPluginVersion => ({
  host: ">=6.0,<7",
  sdk: null,
  published_at: "2026-01-01T00:00:00Z",
  size: 1024,
  sha256: "a".repeat(64),
  permissions: [],
  changelog: "",
  deprecated: false,
  compatible: true,
  ...patch
});

const sourceItem = (
  patch: Partial<MarketSourceItem> = {}
): MarketSourceItem => ({
  id: 7,
  name: "My source",
  source_type: "index",
  url: "https://plugins.example.com/index.json",
  enabled: true,
  allow_private_network: false,
  is_system: false,
  priority: 100,
  last_refreshed_at: null,
  last_error: "",
  token_configured: false,
  config: { allowed_hosts: ["git.example.com"] },
  ...patch
});

describe("market 纯函数", () => {
  it("initialOf 取首字符并大写，空名称回退问号", () => {
    expect(initialOf("acme plugin")).toBe("A");
    expect(initialOf("  插件")).toBe("插");
    expect(initialOf("   ")).toBe("?");
  });

  it("collectCategories 去重、去空并排序", () => {
    const result = collectCategories([
      { categories: ["runtime", "ops"] },
      { categories: ["ops", " ", "ai"] }
    ]);
    expect(result).toEqual(["ai", "ops", "runtime"]);
  });

  it("installedStateOf 内置包优先，其次可更新 / 已安装 / 未安装", () => {
    expect(
      installedStateOf({
        origin: "builtin",
        installed_version: "1.0.0",
        updatable: true
      })
    ).toBe("builtin");
    expect(
      installedStateOf({
        origin: "runtime",
        installed_version: "1.0.0",
        updatable: true
      })
    ).toBe("updatable");
    expect(
      installedStateOf({
        origin: "runtime",
        installed_version: "1.0.0",
        updatable: false
      })
    ).toBe("installed");
    expect(
      installedStateOf({
        origin: "runtime",
        installed_version: null,
        updatable: false
      })
    ).toBe("none");
  });

  it("pickDefaultVersion 优先最新兼容且未弃用版本，逐级回退", () => {
    const rows = [
      version({ version: "1.0.0", published_at: "2026-01-01T00:00:00Z" }),
      version({
        version: "1.1.0",
        published_at: "2026-02-01T00:00:00Z",
        deprecated: true
      }),
      version({
        version: "1.2.0",
        published_at: "2026-03-01T00:00:00Z",
        compatible: false
      })
    ];
    expect(pickDefaultVersion(rows)?.version).toBe("1.0.0");
    expect(
      pickDefaultVersion([
        version({ version: "1.1.0", compatible: false }),
        version({ version: "1.0.0", compatible: false })
      ])?.version
    ).toBe("1.1.0");
    expect(pickDefaultVersion([])).toBeNull();
  });

  it("permissionDiff 去重并拆分已授权与未授权", () => {
    expect(permissionDiff(["a", "b", "a", "c"], ["b", "d"])).toEqual({
      all: ["a", "b", "c"],
      granted: ["b"],
      missing: ["a", "c"]
    });
  });

  it("formatBytes / shortDigest / formatDateTime 处理边界值", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2.0 MB");
    expect(formatBytes(null)).toBe("-");
    expect(shortDigest("a".repeat(32))).toBe(`${"a".repeat(16)}…`);
    expect(shortDigest("abc")).toBe("abc");
    expect(formatDateTime(null)).toBe("");
    expect(formatDateTime("not-a-date")).toBe("not-a-date");
  });

  it("detailInstalledState 复用目录安装态口径", () => {
    expect(
      detailInstalledState({
        origin: "runtime",
        installed: {
          version: "1.0.0",
          enabled: true,
          granted_permissions: []
        },
        updatable: true
      })
    ).toBe("updatable");
  });
});

describe("market 插件源表单校验与序列化", () => {
  it("parseAllowedHosts 支持逗号 / 空白 / 换行并去重", () => {
    expect(
      parseAllowedHosts("a.example.com, b.example.com\n a.example.com")
    ).toEqual(["a.example.com", "b.example.com"]);
  });

  it("index 源校验必填、URL 格式与主机格式", () => {
    const form = emptySourceForm();
    expect(validateSourceForm(form)).toEqual({
      name: "required",
      url: "required"
    });
    form.name = "内网源";
    form.url = "ftp://example.com/index.json";
    expect(validateSourceForm(form).url).toBe("urlInvalid");
    form.url = "https://user:pass@example.com/index.json";
    expect(validateSourceForm(form).url).toBe("urlInvalid");
    form.url = "https://example.com/index.json";
    form.allowedHosts = "https://bad.example.com";
    expect(validateSourceForm(form).allowedHosts).toBe("hostsInvalid");
    form.allowedHosts = "git.example.com, 127.0.0.1:8080";
    expect(validateSourceForm(form)).toEqual({});
  });

  it("github 源校验仓库、资产模式与 Release 数量", () => {
    const form = emptySourceForm();
    form.name = "GitHub 源";
    form.sourceType = "github";
    expect(validateSourceForm(form).repo).toBe("required");
    form.repo = "bad-repo";
    form.assetPattern = "*.zip";
    form.maxReleases = 99;
    expect(validateSourceForm(form)).toEqual({
      repo: "repoInvalid",
      assetPattern: "patternInvalid",
      maxReleases: "maxReleasesInvalid"
    });
    form.repo = "nineaiyu/xadmin-plugins";
    form.assetPattern = "*.xadminpkg";
    form.maxReleases = 20;
    expect(validateSourceForm(form)).toEqual({});
  });

  it("serializeSourceForm 按源类型裁剪字段并保留可选 Token 键", () => {
    const indexForm = emptySourceForm();
    indexForm.name = "  内网源  ";
    indexForm.url = " https://example.com/index.json ";
    indexForm.allowPrivateNetwork = true;
    indexForm.allowedHosts = "git.example.com";
    indexForm.tokenSettingKey = "PLUGIN_SOURCE_TOKEN";
    expect(serializeSourceForm(indexForm)).toEqual({
      name: "内网源",
      source_type: "index",
      enabled: true,
      priority: 100,
      url: "https://example.com/index.json",
      allow_private_network: true,
      config: {
        allowed_hosts: ["git.example.com"],
        token_setting_key: "PLUGIN_SOURCE_TOKEN"
      }
    });

    const githubForm = {
      ...emptySourceForm(),
      name: "GitHub 源",
      sourceType: "github" as const,
      repo: "nineaiyu/xadmin-plugins",
      includePrereleases: true,
      maxReleases: 10,
      priority: 5
    };
    expect(serializeSourceForm(githubForm)).toEqual({
      name: "GitHub 源",
      source_type: "github",
      enabled: true,
      priority: 5,
      config: {
        repo: "nineaiyu/xadmin-plugins",
        asset_pattern: "*.xadminpkg",
        include_prereleases: true,
        max_releases: 10
      }
    });
  });

  it("sourceToForm 往返还原配置，serializeOfficialToggle 仅提交启用态", () => {
    const form = sourceToForm(
      sourceItem({
        config: {
          repo: "owner/repo",
          asset_pattern: "*.xadminpkg",
          include_prereleases: true,
          max_releases: 12,
          token_setting_key: "TOKEN_KEY",
          allowed_hosts: ["a.example.com"]
        }
      })
    );
    expect(form.name).toBe("My source");
    expect(form.allowedHosts).toBe("a.example.com");
    expect(form.priority).toBe(100);
    expect(serializeOfficialToggle(false)).toEqual({ enabled: false });
  });
});

describe("market 请求与问题处理", () => {
  it("problemsOf / detailOf 从响应或异常提取问题与详情", () => {
    const problems = [
      { code: "XADM-PKG-441", message: "bad index", path: "/tmp/index.json" }
    ];
    expect(problemsOf({ data: { problems } })).toEqual(problems);
    expect(problemsOf({ data: null })).toEqual([]);
    expect(detailOf({ detail: "业务失败", data: {} }, "fallback")).toBe(
      "业务失败"
    );
    expect(detailOf({ data: { error: "源不可达" } }, "fallback")).toBe(
      "源不可达"
    );
    expect(detailOf({}, "fallback")).toBe("fallback");
  });

  it("mergeMarketProblems 合并去重并保留顺序", () => {
    const first = { code: "XADM-PKG-440", message: "timeout" };
    const second = { code: "XADM-PKG-441", message: "bad index" };
    expect(mergeMarketProblems([first], undefined, [first, second])).toEqual([
      first,
      second
    ]);
  });

  it("invokeMarket 收敛成功、data.ok=false、业务码失败与异常", async () => {
    await expect(
      invokeMarket(() => Promise.resolve(ok({ value: 1 })), "fallback")
    ).resolves.toEqual({ ok: true, data: { value: 1 } });

    await expect(
      invokeMarket(
        () =>
          Promise.resolve({
            code: 1000,
            detail: "",
            data: {
              ok: false,
              error: "下载失败",
              problems: [{ code: "XADM-PKG-443", message: "sha mismatch" }]
            }
          }),
        "fallback"
      )
    ).resolves.toEqual({
      ok: false,
      detail: "下载失败",
      problems: [{ code: "XADM-PKG-443", message: "sha mismatch" }]
    });

    await expect(
      invokeMarket(
        () =>
          Promise.resolve({
            code: 1001,
            detail: "源不存在",
            data: null
          }),
        "fallback"
      )
    ).resolves.toEqual({ ok: false, detail: "源不存在", problems: [] });

    const call = vi.fn().mockRejectedValue(new Error("Network Error"));
    await expect(invokeMarket(call, "fallback")).resolves.toEqual({
      ok: false,
      detail: "Network Error",
      problems: []
    });
  });
});
