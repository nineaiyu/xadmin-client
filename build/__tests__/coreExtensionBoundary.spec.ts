import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(
  __dirname,
  "../../scripts/check-core-extension-boundary.mjs"
);
const tempDirs: string[] = [];

function makeProject(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "xadmin-core-boundary-"));
  tempDirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, ...rel.split("/"));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content, "utf8");
  }
  return root;
}

function run(root: string, extra: string[] = []) {
  return spawnSync(process.execPath, [SCRIPT, "--root", root, ...extra], {
    encoding: "utf8"
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("check-core-extension-boundary", () => {
  it("核心只依赖共享契约时通过，并跳过测试与扩展目录", () => {
    const root = makeProject({
      "src/api/ai/ai.ts": "export const x = 1;",
      "src/views/welcome/index.vue":
        '<template><div /></template><script setup lang="ts">import { x } from "@/api/ai/ai"; console.log(x);</script>',
      "src/plugins/__tests__/foo.spec.ts":
        'import { page } from "@/extensions/ai/page";',
      "src/extensions/ai/page.vue": "<template><div /></template>",
      "src/views/comment.ts": '// import("@/extensions/ai/page")'
    });
    const result = run(root);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("核心边界门禁通过");
  });

  it("拦截别名、相对路径与动态导入 extensions 的核心源码", () => {
    const root = makeProject({
      "src/views/alias.ts": 'import { page } from "@/extensions/ai/page";',
      "src/views/relative.vue":
        '<script setup lang="ts">\nconst p = () => import("../extensions/ai/page.vue");\n</script>',
      "src/views/sideEffect.ts": 'import "@/extensions/ai/polyfill";',
      "src/extensions/ai/page.vue": "<template><div /></template>"
    });
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("src/views/alias.ts:1");
    expect(result.stderr).toContain("src/views/relative.vue:2");
    expect(result.stderr).toContain("src/views/sideEffect.ts:1");
  });

  it("--report 只输出违例但不失败", () => {
    const root = makeProject({
      "src/views/alias.ts": 'export * from "@/extensions/ai/page";'
    });
    const result = run(root, ["--report"]);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("src/views/alias.ts:1");
  });
});
