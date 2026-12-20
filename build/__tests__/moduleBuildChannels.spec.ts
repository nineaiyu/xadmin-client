import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);

function readRequired(rel: string): string {
  const file = path.join(ROOT, rel);
  expect(existsSync(file), `缺少构建通道文件：${rel}`).toBe(true);
  return readFileSync(file, "utf8");
}

describe("前端构建期模块裁剪参数透传", () => {
  it("Dockerfile 声明默认 full 的 ARG 并在 build 前 ENV 透传", () => {
    const source = readRequired("Dockerfile");
    for (const arg of [
      "ARG VITE_MODULE_PRESET=full",
      "ARG VITE_MODULE_ENABLE=",
      "ARG VITE_MODULE_DISABLE=",
      "ARG VITE_PACKAGE_DISABLE="
    ]) {
      expect(source).toContain(arg);
    }
    expect(source).toContain("ENV VITE_MODULE_PRESET=${VITE_MODULE_PRESET}");
    expect(source).toContain("VITE_MODULE_ENABLE=${VITE_MODULE_ENABLE}");
    expect(source).toContain("VITE_MODULE_DISABLE=${VITE_MODULE_DISABLE}");
    expect(source).toContain("VITE_PACKAGE_DISABLE=${VITE_PACKAGE_DISABLE}");
    expect(
      source.indexOf("VITE_MODULE_PRESET=${VITE_MODULE_PRESET}")
    ).toBeLessThan(source.indexOf("RUN pnpm build"));
    expect(
      source.indexOf("VITE_PACKAGE_DISABLE=${VITE_PACKAGE_DISABLE}")
    ).toBeLessThan(source.indexOf("RUN pnpm build"));
  });

  it("compose 构建入口透传 VITE_MODULE_* / VITE_PACKAGE_DISABLE build-args（默认 full）", () => {
    const source = readRequired("docker-compose.yml");
    expect(source).toContain("VITE_MODULE_PRESET: ${VITE_MODULE_PRESET:-full}");
    expect(source).toContain("VITE_MODULE_ENABLE: ${VITE_MODULE_ENABLE:-}");
    expect(source).toContain("VITE_MODULE_DISABLE: ${VITE_MODULE_DISABLE:-}");
    expect(source).toContain("VITE_PACKAGE_DISABLE: ${VITE_PACKAGE_DISABLE:-}");
  });

  it("发布构建 workflow 与本地 build.sh 透传 VITE_MODULE_* / VITE_PACKAGE_DISABLE", () => {
    const workflow = readRequired(".github/workflows/build-image.yml");
    expect(workflow).toContain("vite_module_preset");
    expect(workflow).toContain("vite_package_disable");
    expect(workflow).toContain(
      "VITE_MODULE_PRESET=${{ inputs.vite_module_preset || 'full' }}"
    );
    expect(workflow).toContain(
      "VITE_MODULE_ENABLE=${{ inputs.vite_module_enable || '' }}"
    );
    expect(workflow).toContain(
      "VITE_MODULE_DISABLE=${{ inputs.vite_module_disable || '' }}"
    );
    expect(workflow).toContain(
      "VITE_PACKAGE_DISABLE=${{ inputs.vite_package_disable || '' }}"
    );
    const buildSh = readRequired("build.sh");
    expect(buildSh).toContain(
      'VITE_MODULE_PRESET="${VITE_MODULE_PRESET:-full}"'
    );
    expect(buildSh).toContain('VITE_MODULE_ENABLE="${VITE_MODULE_ENABLE:-}"');
    expect(buildSh).toContain('VITE_MODULE_DISABLE="${VITE_MODULE_DISABLE:-}"');
    expect(buildSh).toContain(
      'VITE_PACKAGE_DISABLE="${VITE_PACKAGE_DISABLE:-}"'
    );
  });

  it("lint-code workflow 包含官方包级前端裁剪真实构建步骤", () => {
    const workflow = readRequired(".github/workflows/lint-code.yml");
    expect(workflow).toContain("VITE_PACKAGE_DISABLE=open_platform pnpm build");
  });

  it("安装器 config profile 提示 preset 后果与前端重建命令（兄弟仓缺失时跳过）", () => {
    const installerConfig = path.resolve(
      ROOT,
      "../../xadmin-installer/scripts/config.sh"
    );
    if (!existsSync(installerConfig)) return;
    const source = readFileSync(installerConfig, "utf8");
    expect(source).toContain("plugin_runtime");
    expect(source).toContain("VITE_MODULE_PRESET=<preset>");
    expect(source).toContain("runtime plugin host");
  });
});
