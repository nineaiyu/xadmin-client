// 多组件库的国际化和本地项目国际化兼容
import { createI18n, type Composer, type I18n } from "vue-i18n";
import { watch, type App } from "vue";
import { responsiveStorageNameSpace } from "@/config";
import { isObject, storageLocal } from "@pureadmin/utils";

// element-plus 国际化（zh 随首屏；en 在 ensureLocale 内动态加载，避免进入首屏闭包）
import zhLocale from "element-plus/es/locale/lang/zh-cn";

// 语言包按需加载：zh-CN 是默认语言与源语言（transformI18n 的同步 key 探测依赖它），
// 随首屏 eager 加载；其余语言（en）在「初始语言为 en」或「切换到 en」时动态加载，
// 避免 en 语料（约 15 KB gzip）进入首屏闭包。
type LocaleMessages = Record<string, unknown>;
type LocaleModule = { default?: LocaleMessages };

/** 扩展词条来源：顶层键作为扩展命名空间，dir 用于冲突报错定位 */
export type ExtensionLocaleSource = {
  dir: string;
  messages: LocaleMessages;
};

const eagerLocaleFiles = import.meta.glob("../../locales/zh-CN.{yaml,yml}", {
  eager: true
});
const lazyLocaleFiles = import.meta.glob([
  "../../locales/*.{yaml,yml}",
  "!../../locales/zh-CN.{yaml,yml}"
]);
// 扩展独立词条：zh-CN 随首屏 eager 合并；en 与宿主 en 一同懒加载
const extensionZhFiles = import.meta.glob(
  "../extensions/*/locales/zh-CN.{yaml,yml}",
  { eager: true }
);
const lazyExtensionEnFiles = import.meta.glob(
  "../extensions/*/locales/en.{yaml,yml}"
);

const siphonI18n = (function () {
  // 仅初始化一次国际化配置
  const cache: Record<string, LocaleMessages> = Object.fromEntries(
    Object.entries(eagerLocaleFiles).map(([key, value]) => {
      // 语料文件名格式固定（zh-CN.yaml 等），未匹配到前缀时退回空串
      const matched = key.match(/([A-Za-z0-9-_]+)\./i)?.[1] ?? "";
      return [matched, (value as LocaleModule).default ?? {}];
    })
  );
  return (prefix = "zh-CN") => {
    return cache[prefix];
  };
})();

/** 从 glob 路径（如 ../extensions/demo-plugin/locales/zh-CN.yaml）提取扩展目录 */
function extensionDirOf(path: string) {
  const matched = path.match(/(?:^|\/)extensions\/([^/]+)\/locales\//);
  return matched ? `src/extensions/${matched[1]}` : path;
}

/**
 * 合并扩展词条：顶层键即扩展命名空间，与宿主或其它扩展同名时抛错（fail-fast）。
 * 无扩展词条时返回空对象，宿主行为不变。
 */
export function mergeExtensionLocales(
  hostMessages: LocaleMessages,
  sources: ExtensionLocaleSource[]
): LocaleMessages {
  const merged: LocaleMessages = {};
  const owners = new Map<string, string>();
  for (const key of Object.keys(hostMessages)) owners.set(key, "宿主 locales");
  for (const source of sources) {
    for (const [key, value] of Object.entries(source.messages)) {
      const owner = owners.get(key);
      if (owner) {
        throw new Error(
          `扩展词条顶层键冲突: ${key}（扩展目录 ${source.dir} 与 ${owner} 同名）`
        );
      }
      owners.set(key, `扩展目录 ${source.dir}`);
      merged[key] = value;
    }
  }
  return merged;
}

function toExtensionSources(
  modules: Record<string, LocaleModule>
): ExtensionLocaleSource[] {
  return Object.entries(modules)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, mod]) => ({
      dir: extensionDirOf(path),
      messages: mod.default ?? {}
    }));
}

const hostZhMessages = siphonI18n("zh-CN");
const extensionZhMessages = mergeExtensionLocales(
  hostZhMessages,
  toExtensionSources(extensionZhFiles as Record<string, LocaleModule>)
);
const mergedZhMessages: LocaleMessages = {
  ...hostZhMessages,
  ...extensionZhMessages
};

/** 读取 lazy glob 中的语料（按文件名精确匹配，形如 `../../locales/en.yaml`） */
async function loadLazyLocale(name: string): Promise<LocaleMessages> {
  const entry = Object.entries(lazyLocaleFiles).find(([key]) =>
    new RegExp(`/${name}\\.[a-z]+$`, "i").test(key)
  );
  if (!entry) return {};
  const mod = (await entry[1]()) as LocaleModule;
  return mod.default ?? {};
}

/** 懒加载并合并全部扩展 en 词条（逐个加载全部匹配文件，而非只取首个） */
async function loadExtensionEn(
  hostMessages: LocaleMessages
): Promise<LocaleMessages> {
  const entries = Object.entries(lazyExtensionEnFiles).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  const sources = await Promise.all(
    entries.map(async ([path, loader]) => ({
      dir: extensionDirOf(path),
      messages: ((await loader()) as LocaleModule).default ?? {}
    }))
  );
  return mergeExtensionLocales(hostMessages, sources);
}

export const localesConfigs = {
  zh: {
    ...mergedZhMessages,
    ...zhLocale
  }
};

/** 对象键展开栈元素（getObjectKeys 内部使用） */
type ObjectKeyStackItem = {
  obj: Record<string, unknown>;
  key: string;
};

/** 获取对象中所有嵌套对象的key键，并将它们用点号分割组成字符串 */
function getObjectKeys(obj: Record<string, unknown>) {
  const stack: ObjectKeyStackItem[] = [];
  const keys: Set<string> = new Set();

  stack.push({ obj, key: "" });

  while (stack.length > 0) {
    const item = stack.pop();
    if (!item) break;
    const { obj, key } = item;

    for (const k in obj) {
      const newKey = key ? `${key}.${k}` : k;
      const value = obj[k];

      if (value && isObject(value)) {
        stack.push({ obj: value, key: newKey });
      } else {
        // 叶子节点必须登记完整点分路径；登记父路径会让
        // transformI18n("login.logoutSuccess") 永远探测不到而回退原始 key
        keys.add(newKey);
      }
    }
  }

  return keys;
}

/** 将展开的key缓存 */
const keysCache: Map<string, Set<string>> = new Map();
const flatI18n = (prefix = "zh-CN") => {
  let cache = keysCache.get(prefix);
  if (!cache) {
    cache = getObjectKeys(
      prefix === "zh-CN" ? mergedZhMessages : siphonI18n(prefix)
    );
    keysCache.set(prefix, cache);
  }
  return cache;
};

/**
 * 国际化转换工具函数（自动读取根目录locales文件夹下文件进行国际化匹配）
 * @param message message
 * @returns 转化后的message
 */
export function transformI18n(message: string | Record<string, string> = "") {
  if (!message) {
    return "";
  }

  // 处理存储动态路由的title,格式 {zh:"",en:""}
  if (typeof message === "object") {
    const locale = i18n.global.locale;
    const current = typeof locale === "string" ? locale : locale.value;
    return message[current];
  }

  // 命中片段用于判断「是否带命名空间」（.input 即完整原文）
  const matchedInput = message.match(/(\S*)\./)?.input;

  // legacy: false 下 global 为 Composer（I18n 类型的 global 是 Composer | VueI18n 联合，此处收窄）
  const composer = i18n.global as Composer;

  if (matchedInput && flatI18n("zh-CN").has(matchedInput)) {
    return composer.t(message);
  } else if (!matchedInput && Object.hasOwn(mergedZhMessages, message)) {
    // 兼容非嵌套形式的国际化写法
    return composer.t(message);
  } else {
    return message;
  }
}

/** 此函数只是配合i18n Ally插件来进行国际化智能提示，并无实际意义（只对提示起作用），如果不需要国际化可删除 */
export const $t = (key: string) => key;

export const i18n: I18n = createI18n({
  legacy: false,
  locale:
    storageLocal().getItem<StorageConfigs>(
      `${responsiveStorageNameSpace()}locale`
    )?.locale ?? "zh",
  // 回退链以中文语料优先：zh 常驻（eager），en 是懒加载语言——
  // 回退 en 会让「中文界面里动态 key 缺失」呈现英文文案；zh/en 词条对称由
  // locale-keys 守护保证，回退 zh 仍能给出可读文案而非英文串
  fallbackLocale: "zh",
  messages: localesConfigs
});

/**
 * 按需加载语言包（en 不随首屏闭包）。
 *
 * zh 为默认语言（eager 已就绪）；en 首次需要时动态加载 en.yaml + element-plus en locale
 * 并写入 i18n（setLocaleMessage）。调用点：app.mount 前（初始语言为 en 时）与语言切换处。
 */
let enLoaded = false;
/** 进行中的 en 加载：并发调用复用同一 Promise，避免重复拉取语料 */
let enLoading: Promise<void> | null = null;
export async function ensureLocale(locale?: string) {
  // legacy: false 下 global 为 Composer（I18n 类型的 locale 是 string | WritableComputedRef 联合，此处收窄）
  const rawLocale = i18n.global.locale;
  const current = typeof rawLocale === "string" ? rawLocale : rawLocale.value;
  const target = locale ?? String(current);
  if (target !== "en" || enLoaded) return;
  if (enLoading) return enLoading;
  enLoading = (async () => {
    const [hostEn, ep] = await Promise.all([
      loadLazyLocale("en"),
      import("element-plus/es/locale/lang/en")
    ]);
    const extensionEn = await loadExtensionEn({ ...hostZhMessages, ...hostEn });
    (i18n.global as Composer).setLocaleMessage("en", {
      ...hostEn,
      ...extensionEn,
      ...ep.default
    });
    enLoaded = true;
    enLoading = null;
  })().catch(error => {
    enLoading = null;
    throw error;
  });
  return enLoading;
}

// 兜底：任何路径把 locale 切成 en（站点配置恢复、布局初始化等）时自动补齐语言包，
// 避免出现「locale=en 但 en 语料未加载」的 key 泄漏；同时把 html.lang 与语言保持同步
// （index.html 是静态产物，构建期不知道运行时语言——影响无障碍与浏览器翻译判定）
const localeRef = i18n.global.locale;
if (typeof localeRef !== "string") {
  watch(localeRef, value => {
    const locale = String(value);
    document.documentElement.lang = locale === "zh" ? "zh-CN" : locale;
    void ensureLocale(locale);
  });
}

/** 当前界面语言标记（utils / 事件回调内无组件上下文时取值用，如列表连接符口径） */
export function currentLocale(): string {
  return typeof localeRef === "string" ? localeRef : String(localeRef.value);
}

export function useI18n(app: App) {
  app.use(i18n);
}
