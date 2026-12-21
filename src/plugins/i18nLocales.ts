/**
 * i18n 词条合并与展平的纯函数工具（无状态，供 `i18n.ts` 与测试复用）。
 */
import { isObject } from "@pureadmin/utils";

export type LocaleMessageValue =
  string | LocaleMessageValue[] | { [key: string]: LocaleMessageValue };
export type LocaleMessages = { [key: string]: LocaleMessageValue };
export type LocaleModule = { default?: LocaleMessages };

/** 扩展词条来源：顶层键作为扩展命名空间，dir 用于冲突报错定位 */
export type ExtensionLocaleSource = {
  dir: string;
  messages: LocaleMessages;
};

/** 从 eager glob 文件表提取指定语言前缀语料（语料文件名形如 zh-CN.yaml） */
export function loadEagerLocale(
  files: Record<string, unknown>,
  prefix = "zh-CN"
): LocaleMessages {
  for (const [key, value] of Object.entries(files)) {
    const matched = key.match(/([A-Za-z0-9-_]+)\./i)?.[1] ?? "";
    if (matched === prefix) {
      return (value as LocaleModule).default ?? {};
    }
  }
  return {};
}

/** 扩展 id 对应的冲突定位目录标签（与 extensionDirOf 口径一致） */
export function extensionDirOfId(extensionId: string): string {
  return `src/extensions/${extensionId}`;
}

/** 从 glob 路径（如 ../extensions/demo-plugin/locales/zh-CN.yaml）提取扩展目录 */
export function extensionDirOf(path: string) {
  const matched = path.match(/(?:^|\/)extensions\/([^/]+)\/locales\//);
  return matched ? `src/extensions/${matched[1]}` : path;
}

/** 把扩展词条模块表（glob 结果）转换为按目录排序的词条来源 */
export function toExtensionSources(
  modules: Record<string, LocaleModule>
): ExtensionLocaleSource[] {
  return Object.entries(modules)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, mod]) => ({
      dir: extensionDirOf(path),
      messages: mod.default ?? {}
    }));
}

/** 按文件名精确匹配读取 lazy glob 中的语料（形如 `../../locales/en.yaml`） */
export async function loadLazyLocaleFrom(
  entries: Record<string, () => Promise<unknown>>,
  name: string
): Promise<LocaleMessages> {
  const matched = Object.entries(entries).find(([key]) =>
    new RegExp(`/${name}\\.[a-z]+$`, "i").test(key)
  );
  if (!matched) return {};
  const mod = (await matched[1]()) as LocaleModule;
  return mod.default ?? {};
}

/** 逐个加载全部匹配的扩展 en 词条来源 */
export async function loadExtensionEnSourcesFrom(
  entries: Record<string, () => Promise<unknown>>
): Promise<ExtensionLocaleSource[]> {
  const sorted = Object.entries(entries).sort(([a], [b]) => a.localeCompare(b));
  return Promise.all(
    sorted.map(async ([path, loader]) => ({
      dir: extensionDirOf(path),
      messages: ((await loader()) as LocaleModule).default ?? {}
    }))
  );
}

/** 模块独占词条的冲突定位标签 */
export function moduleSourceLabel(
  moduleId: string,
  lang: "zh-CN" | "en"
): string {
  return `模块 ${moduleId}（src/modules/${moduleId}/locales/${lang}.yaml）`;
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

/**
 * 懒加载单个扩展词条时增量合并：顶层键与本扩展预留命名空间之外的
 * 宿主 / 其它扩展 / 模块 / runtime 扩展冲突时 fail-fast。
 */
export function mergeLazyExtensionLocale(
  baseMessages: LocaleMessages,
  source: ExtensionLocaleSource,
  options: {
    lang?: string;
    ownerOf?: (key: string) => string | undefined;
  } = {}
): LocaleMessages {
  const lang = options.lang ?? "zh-CN";
  const ownLabel = `扩展目录 ${source.dir}`;
  for (const key of Object.keys(source.messages)) {
    const owner = options.ownerOf?.(key);
    if (owner && owner !== ownLabel) {
      throw new Error(
        `扩展词条顶层键冲突: ${key}（${lang} 扩展目录 ${source.dir} 与 ${owner} 同名）`
      );
    }
    if (!owner && Object.hasOwn(baseMessages, key)) {
      throw new Error(
        `扩展词条顶层键冲突: ${key}（${lang} 扩展目录 ${source.dir} 与宿主/已加载命名空间 同名）`
      );
    }
  }
  return { ...baseMessages, ...source.messages };
}

/**
 * 合并模块独占词条：模块顶层键与宿主/扩展/其它模块同名时 fail-fast，
 * 报错含冲突键、模块来源与既有归属。
 */
export function mergeModuleLocales(
  baseMessages: LocaleMessages,
  moduleId: string,
  messages: LocaleMessages,
  options: {
    lang?: string;
    ownerOf?: (key: string) => string | undefined;
  } = {}
): LocaleMessages {
  const lang = options.lang ?? "zh-CN";
  for (const key of Object.keys(messages)) {
    if (Object.hasOwn(baseMessages, key)) {
      const owner = options.ownerOf?.(key) ?? "宿主/已加载命名空间";
      throw new Error(
        `模块词条顶层键冲突: ${key}（模块 ${moduleId} 的 ${lang} 词条与 ${owner} 同名）`
      );
    }
  }
  return { ...baseMessages, ...messages };
}

/** 对象键展开栈元素（getObjectKeys 内部使用） */
type ObjectKeyStackItem = {
  obj: Record<string, unknown>;
  key: string;
};

/** 获取对象中所有嵌套对象的key键，并将它们用点号分割组成字符串 */
export function getObjectKeys(obj: Record<string, unknown>) {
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
