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
