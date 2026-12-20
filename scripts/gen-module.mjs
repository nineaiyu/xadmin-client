#!/usr/bin/env node
// 客户端模块脚手架：生成页面薄壳 + API 占位模块 + 待合并的 locale / 菜单片段。
// 扩展模式（--extension）只生成符合扩展边界与 i18n 协议的扩展骨架，
// 不生成 src/views 与 src/api 文件。
//
// 用法：
//   pnpm gen:module <module> [page]                   # page 省略时默认与 module 同名
//   pnpm gen:module crm customer --force              # 覆盖已存在的目标文件
//   pnpm gen:module crm customer --extension          # 扩展模式（src/extensions/<module>/）
//   node scripts/gen-module.mjs --self-test           # 临时目录自检（不引入新依赖）
//
// 口径：
// - 只生成「薄壳」：页面不写假业务接口，API 模块只保留集中的路径常量和继承
//   BaseApi 的占位类，真实字段/动作按后端元数据协议接入；
// - scaffold/<module>/ 下的 locale 与 menu 片段只落盘到该目录，绝不直接改
//   locales/zh-CN.yaml、en.yaml 或后端 seeds/，避免脚手架静默污染词条与权限点；
// - 扩展模式页面只从 @/sdk/plugin 稳定面导入，locale 落 src/extensions/<module>/locales/
//   （扩展词条命名空间，由宿主自动合并，不并入宿主 locales）；
// - 已存在即失败（防误覆盖），--force 才覆盖。
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NAME_RE = /^[a-z][a-z0-9_-]*$/;

// 种子主键：与后端 system/services/module_scaffold.py 同算法 / 同命名空间
// uuid5(NAMESPACE_DNS, "xadmin.module_scaffold") + uuid5(ns, `${model}:${app}:${name}`)。
const DNS_NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

function uuid5(namespace, name) {
  const nsBytes = Buffer.from(namespace.replace(/-/g, ""), "hex");
  const hash = createHash("sha1")
    .update(nsBytes)
    .update(Buffer.from(name, "utf8"))
    .digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const SEED_NAMESPACE = uuid5(DNS_NAMESPACE, "xadmin.module_scaffold");

function seedPk(model, app, name) {
  return uuid5(SEED_NAMESPACE, `${model}:${app}:${name}`);
}

const HELP = `客户端模块脚手架

用法:
  pnpm gen:module <module> [page] [--extension] [--force]
  node scripts/gen-module.mjs --self-test

参数:
  module       模块目录名（小写字母开头，可含数字、-、_）
  page         页面目录名；省略时取 module
  --extension  扩展模式：生成 src/extensions/<module>/ 骨架（不生成 src/views、src/api）
  --force      覆盖已存在的目标文件
  --self-test  在临时目录分别生成普通与扩展模式并校验（不写仓库）
  -h, --help   显示本帮助

输出（默认模式）:
  src/views/<module>/<page>/index.vue
  src/api/<module>/<page>.ts
  scaffold/<module>/locales.zh.yaml
  scaffold/<module>/locales.en.yaml
  scaffold/<module>/menu.json

输出（--extension 扩展模式）:
  src/extensions/<module>/<page>/index.vue
  src/extensions/<module>/locales/zh-CN.yaml
  src/extensions/<module>/locales/en.yaml
  scaffold/<module>/menu.json
`;

const pascal = value =>
  value
    .split(/[-_]/)
    .filter(Boolean)
    .map(part => part[0].toUpperCase() + part.slice(1))
    .join("");

const camel = value => {
  const result = pascal(value);
  return result[0].toLowerCase() + result.slice(1);
};

function parseArgs(argv) {
  const flags = new Set(argv.filter(item => item.startsWith("-")));
  const positional = argv.filter(item => !item.startsWith("-"));
  return { flags, positional };
}

function buildNames(module, page) {
  const pageName = page ?? module;
  if (!NAME_RE.test(module)) {
    throw new Error(`module 命名不合法：${module}（要求 ${NAME_RE}）`);
  }
  if (!NAME_RE.test(pageName)) {
    throw new Error(`page 命名不合法：${pageName}（要求 ${NAME_RE}）`);
  }
  const component = pascal(module) + pascal(pageName);
  const localeName = camel(module) + pascal(pageName);
  const apiConst =
    `${module}_${pageName}`.replace(/-/g, "_").toUpperCase() + "_API";
  const apiInstance = camel(module) + pascal(pageName) + "Api";
  const apiPath = `/api/${module}/${pageName}`;
  return {
    module,
    pageName,
    component,
    localeName,
    apiConst,
    apiInstance,
    apiPath
  };
}

function viewTemplate(names) {
  return `<script lang="ts" setup>
import RePage from "@/components/RePage";

defineOptions({
  name: "${names.component}" // 必须定义，用于菜单自动匹配组件
});

// 下一步接线（脚手架故意不生成假业务接口）：
// 1. 后端：ViewSet 混入 SearchFieldsAction / SearchColumnsAction 并声明 table_fields，
//    路由前缀与 src/api/${names.apiPath.replace(/^\/api\//, "")}.ts 中的 ${names.apiConst} 保持一致；
// 2. 前端：页面稳定后把 RePage 换成 RePlusPage，:api 传 ${names.apiInstance}，按权限点补 :auth；
// 3. 菜单：把 scaffold 下的 menu.json 片段合并进后端 <app>/seeds/menu.json + menumeta.json；
// 4. 词条：把 scaffold 下的 locales.zh.yaml / locales.en.yaml 合并进 locales 对应文件。
</script>

<template>
  <RePage>
    <el-empty description="${names.component} 页面待接线" />
  </RePage>
</template>
`;
}

function apiTemplate(names) {
  const apiFile = `${names.module}/${names.pageName}`;
  return `import { BaseApi } from "@/api/base";

/** ${names.component} 接口基地址：只在这里改路径，页面不要散落 URL 字面量 */
export const ${names.apiConst} = "${names.apiPath}";

class ${pascal(names.apiInstance)} extends BaseApi {}

/**
 * ${names.component} 占位 API：继承 BaseApi 的列表/详情/增改删与元数据方法。
 * 下一步按后端真实契约补业务方法（动作路径统一拼 ${names.apiConst}），
 * 后端接口登记见 xadmin-server/<app>/seeds/menu.json 的权限点。
 */
export const ${names.apiInstance} = new ${pascal(names.apiInstance)}(${names.apiConst});
// 生成文件：src/api/${apiFile}.ts
`;
}

function localeZh(names) {
  return `${names.localeName}:
  title: ${names.component}
  pending: ${names.component} 页面待接线
`;
}

function localeEn(names) {
  return `${names.localeName}:
  title: ${names.component}
  pending: ${names.component} page is not wired yet
`;
}

function extensionViewTemplate(names) {
  return `<script lang="ts" setup>
// 扩展页面骨架：src/extensions/${names.module}/${names.pageName}/index.vue
// - 组件名 ${names.component} 即菜单 name 与权限点后缀（defineOptions.name 需与后端菜单种子一致），改名即断路由；
// - 扩展边界：只允许从 @/sdk/plugin、同扩展相对路径与白名单共享依赖导入，不要穿透组件 / 接口层内部路径；
// - 校验：pnpm check:extension-boundary、pnpm check:i18n（扩展词条 zh/en 对称）。
import { BaseApi, defineListPage, RePlusPage } from "@/sdk/plugin";

defineOptions({
  name: "${names.component}"
});

const ${names.apiInstance} = new BaseApi("${names.apiPath}");
const { api, auth, tableRef } = defineListPage({
  api: ${names.apiInstance},
  localeName: "${names.localeName}"
});
</script>

<template>
  <RePlusPage ref="tableRef" :api="api" :auth="auth" :selection="Boolean(auth.batchDestroy)" locale-name="${names.localeName}" />
</template>
`;
}

function extensionLocaleZh(names) {
  return `# 扩展词条：src/extensions/${names.module}/locales/zh-CN.yaml；顶层键 ${names.localeName} 是扩展命名空间，由 src/plugins/i18n.ts 自动合并，不再并入宿主 locales，不得与宿主或其它扩展重名。
${names.localeName}:
  title: ${names.component}
  pending: ${names.component} 页面待接线
`;
}

function extensionLocaleEn(names) {
  return `# 扩展词条：src/extensions/${names.module}/locales/en.yaml；顶层键 ${names.localeName} 是扩展命名空间，由 src/plugins/i18n.ts 自动合并，不再并入宿主 locales，不得与宿主或其它扩展重名。
${names.localeName}:
  title: ${names.component}
  pending: ${names.component} page is not wired yet
`;
}

function menuFragment(names, extension = false) {
  const menuPk = seedPk("system.menu", names.module, names.component);
  const metaPk = seedPk("system.menumeta", names.module, names.component);
  const segment = names.apiPath.replace(/^\/api\//, "");
  const component = extension
    ? `extensions/${names.module}/${names.pageName}/index`
    : `${segment}/index`;
  const instruction = extension
    ? "扩展页面菜单：把 menus 合并进所属应用或插件包的 <app>/seeds/menu.json，permission_points 合并进 <app>/seeds/menumeta.json，并执行 sync_menu_permissions --update-seed 做权限点对账；pk / parent / meta 需替换为库中真实值。"
    : "把 menus 合并进后端 <app>/seeds/menu.json，permission_points 合并进 <app>/seeds/menumeta.json（或按 sync_menu_permissions --update-seed 回写）；pk / parent / meta 需替换为库中真实值。";
  return `${JSON.stringify(
    {
      _instruction: instruction,
      menus: [
        {
          model: "system.menu",
          pk: menuPk,
          fields: {
            parent: null,
            menu_type: 1,
            name: names.component,
            rank: 9999,
            path: `/${segment}/index`,
            component,
            is_active: true,
            meta: metaPk,
            method: "",
            model: []
          }
        }
      ],
      permission_points: [
        {
          name: `list:${names.component}`,
          path: `api/${segment}$`,
          method: "GET",
          menu: menuPk
        }
      ]
    },
    null,
    2
  )}\n`;
}

function plannedExtensionFiles(root, module, page, names) {
  return [
    {
      file: path.join(root, "src", "extensions", module, page, "index.vue"),
      content: extensionViewTemplate(names)
    },
    {
      file: path.join(
        root,
        "src",
        "extensions",
        module,
        "locales",
        "zh-CN.yaml"
      ),
      content: extensionLocaleZh(names)
    },
    {
      file: path.join(root, "src", "extensions", module, "locales", "en.yaml"),
      content: extensionLocaleEn(names)
    },
    {
      file: path.join(root, "scaffold", module, "menu.json"),
      content: menuFragment(names, true)
    }
  ];
}

function plannedFiles(root, module, page, names, extension = false) {
  if (extension) return plannedExtensionFiles(root, module, page, names);
  return [
    {
      file: path.join(root, "src", "views", module, page, "index.vue"),
      content: viewTemplate(names)
    },
    {
      file: path.join(root, "src", "api", module, `${page}.ts`),
      content: apiTemplate(names)
    },
    {
      file: path.join(root, "scaffold", module, "locales.zh.yaml"),
      content: localeZh(names)
    },
    {
      file: path.join(root, "scaffold", module, "locales.en.yaml"),
      content: localeEn(names)
    },
    {
      file: path.join(root, "scaffold", module, "menu.json"),
      content: menuFragment(names)
    }
  ];
}

async function generate(
  root,
  module,
  page,
  { force = false, extension = false } = {}
) {
  const names = buildNames(module, page);
  const files = plannedFiles(root, module, page, names, extension);
  const existing = files.filter(item => existsSync(item.file));
  if (existing.length && !force) {
    const list = existing
      .map(item => path.relative(root, item.file))
      .join("\n  ");
    throw new Error(`目标已存在，拒绝覆盖（确认后加 --force）：\n  ${list}`);
  }
  for (const item of files) {
    await mkdir(path.dirname(item.file), { recursive: true });
    await writeFile(item.file, item.content, "utf-8");
  }
  return { names, files, extension };
}

function printNextSteps(module, names, extension = false) {
  if (extension) {
    printExtensionNextSteps(module, names);
    return;
  }
  const prefix = path.join("src", "views", module);
  console.log(`
已生成：
  ${path.join(prefix, names.pageName, "index.vue")}
  ${path.join("src", "api", module, `${names.pageName}.ts`)}
  ${path.join("scaffold", module, "locales.zh.yaml")}
  ${path.join("scaffold", module, "locales.en.yaml")}
  ${path.join("scaffold", module, "menu.json")}

下一步（复制到这些文件）：
  1) scaffold/${module}/locales.zh.yaml -> locales/zh-CN.yaml（顶层键 ${names.localeName}，en 同理）
  2) scaffold/${module}/menu.json 的 menus -> xadmin-server/<app>/seeds/menu.json
     permission_points -> xadmin-server/<app>/seeds/menumeta.json
  3) 后端执行：python manage.py sync_menu_permissions --update-seed
     再用 --dry-run 确认缺口 0 条
  4) 页面接线步骤见 src/views/${module}/${names.pageName}/index.vue 顶部注释
`);
}

function printExtensionNextSteps(module, names) {
  const extDir = path.join("src", "extensions", module);
  console.log(`
已生成（扩展模式）：
  ${path.join(extDir, names.pageName, "index.vue")}
  ${path.join(extDir, "locales", "zh-CN.yaml")}
  ${path.join(extDir, "locales", "en.yaml")}
  ${path.join("scaffold", module, "menu.json")}

下一步（扩展模式）：
  1) 扩展页面：${path.join(extDir, names.pageName, "index.vue")}（仅从 @/sdk/plugin 导入；组件名 ${names.component} 与菜单 name / 权限点后缀一致）
  2) 扩展词条：${path.join(extDir, "locales", "zh-CN.yaml")} 与 en.yaml 由 src/plugins/i18n.ts 自动合并，无需改动宿主 locales
  3) scaffold/${module}/menu.json 的 menus -> xadmin-server/<app>/seeds/menu.json
     permission_points -> xadmin-server/<app>/seeds/menumeta.json，并做权限点对账
  4) 后端执行：python manage.py sync_menu_permissions --update-seed
     再用 --dry-run 确认缺口 0 条
  5) 校验：pnpm check:extension-boundary、pnpm check:i18n、pnpm check:menu-components
`);
}

async function assertPlainSelfTest(tmpRoot) {
  const { files } = await generate(tmpRoot, "crm", "customer");
  for (const item of files) {
    const text = await readFile(item.file, "utf-8");
    if (!text.trim()) throw new Error(`自检失败，文件为空：${item.file}`);
  }
  const view = await readFile(files[0].file, "utf-8");
  if (!view.includes('name: "CrmCustomer"')) {
    throw new Error("自检失败：页面缺少 defineOptions name");
  }
  const api = await readFile(files[1].file, "utf-8");
  if (!api.includes('"/api/crm/customer"')) {
    throw new Error("自检失败：API 模块缺少路径常量");
  }
  const menu = JSON.parse(await readFile(files[4].file, "utf-8"));
  if (menu.menus?.[0]?.fields?.component !== "crm/customer/index") {
    throw new Error("自检失败：menu.json 片段结构不正确");
  }
  if (
    menu.menus[0].pk !== "ef08df14-8aed-59f0-899b-8c20c34e907b" ||
    menu.menus[0].fields.meta !== "bb406507-cd93-5153-9593-17415e53586e" ||
    menu.permission_points[0].menu !== menu.menus[0].pk
  ) {
    throw new Error("自检失败：种子主键与后端 uuid5 向量不一致");
  }
  let rejected = false;
  try {
    await generate(tmpRoot, "crm", "customer");
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("自检失败：已存在文件未被拒绝");
  return files.length;
}

async function assertExtensionSelfTest(tmpRoot) {
  const assert = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const { files } = await generate(tmpRoot, "crm", "customer", {
    extension: true
  });
  for (const item of files) {
    const text = await readFile(item.file, "utf-8");
    assert(text.trim().length > 0, `自检失败，文件为空：${item.file}`);
  }
  const view = await readFile(files[0].file, "utf-8");
  assert(view.includes('from "@/sdk/plugin"'), "自检失败：缺少 SDK 导入");
  assert(
    !view.includes("@/api/base") && !view.includes("@/components"),
    "自检失败：扩展页面出现内部实现路径"
  );
  assert(view.includes('name: "CrmCustomer"'), "自检失败：缺少组件名");
  assert(view.includes("defineListPage"), "自检失败：缺少装配");
  const [zh, en] = await Promise.all(
    [files[1].file, files[2].file].map(file => readFile(file, "utf-8"))
  );
  const keysOf = (text, pattern) =>
    text
      .split("\n")
      .filter(line => pattern.test(line))
      .map(line => line.trim().split(":")[0]);
  assert(
    keysOf(zh, /^[A-Za-z0-9_-]+:/).join(",") === "crmCustomer" &&
      keysOf(en, /^[A-Za-z0-9_-]+:/).join(",") === "crmCustomer",
    "自检失败：扩展词条顶层键不正确"
  );
  assert(
    keysOf(zh, /^ {2}[A-Za-z0-9_-]+:/).join(",") ===
      keysOf(en, /^ {2}[A-Za-z0-9_-]+:/).join(","),
    "自检失败：扩展词条 zh/en 不对称"
  );
  const menu = JSON.parse(await readFile(files[3].file, "utf-8"));
  const fields = menu.menus?.[0]?.fields ?? {};
  assert(
    fields.component === "extensions/crm/customer/index" &&
      fields.path === "/crm/customer/index",
    "自检失败：扩展 menu.json component/path 不正确"
  );
  const permission = menu.permission_points?.[0] ?? {};
  assert(
    permission.path === "api/crm/customer$" &&
      permission.name === "list:CrmCustomer" &&
      permission.method === "GET",
    "自检失败：扩展 menu.json 权限点不正确"
  );
  assert(
    !existsSync(path.join(tmpRoot, "src", "views")) &&
      !existsSync(path.join(tmpRoot, "src", "api")),
    "自检失败：扩展模式不应生成 src/views 或 src/api"
  );
  let rejected = false;
  try {
    await generate(tmpRoot, "crm", "customer", { extension: true });
  } catch {
    rejected = true;
  }
  assert(rejected, "自检失败：扩展模式已存在文件未被拒绝");
  return files.length;
}

async function selfTest() {
  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "xadmin-gen-module-"));
  try {
    const plainCount = await assertPlainSelfTest(path.join(tmpRoot, "plain"));
    const extensionCount = await assertExtensionSelfTest(
      path.join(tmpRoot, "extension")
    );
    console.log(
      `[ok] gen-module 自检通过（普通模式 ${plainCount} 个文件 / 扩展模式 ${extensionCount} 个文件，临时目录已清理）`
    );
  } finally {
    await rm(tmpRoot, { recursive: true, force: true });
  }
}

const { flags, positional } = parseArgs(process.argv.slice(2));
if (flags.has("--help") || flags.has("-h") || flags.has("-help")) {
  console.log(HELP);
  process.exit(0);
}

if (flags.has("--self-test")) {
  selfTest().catch(error => {
    console.error(`[fail] ${error.message}`);
    process.exit(1);
  });
} else {
  const [module, page] = positional;
  if (!module) {
    console.error(HELP);
    process.exit(1);
  }
  generate(ROOT, module, page, {
    force: flags.has("--force"),
    extension: flags.has("--extension")
  })
    .then(({ names, extension }) => printNextSteps(module, names, extension))
    .catch(error => {
      console.error(`[fail] ${error.message}`);
      process.exit(1);
    });
}
