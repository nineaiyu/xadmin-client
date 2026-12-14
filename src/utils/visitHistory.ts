import { responsiveStorageNameSpace } from "@/config";

/**
 * 页签访问历史（设置面板 →「布局」→「页签访问历史」）。
 *
 * 语义：按访问顺序记录页面路径，关闭当前页签时
 * 优先回到「上一个访问过的」页签，而不是简单地回到最后一个页签。
 *
 * 存储：sessionStorage（随浏览器会话，关窗即清），上限 50 条；
 * 读写都做容错——隐私模式或配额异常时静默降级为「无历史」（不影响导航）。
 */
const MAX_VISIT_HISTORY = 50;

const storageKey = () => `${responsiveStorageNameSpace()}visit-history`;

function read(): string[] {
  try {
    const raw = sessionStorage.getItem(storageKey());
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function write(list: string[]) {
  try {
    sessionStorage.setItem(
      storageKey(),
      JSON.stringify(list.slice(-MAX_VISIT_HISTORY))
    );
  } catch {
    /* 写入失败（隐私模式 / 配额）时放弃记录，不影响导航 */
  }
}

/** 记录一次访问：同一路径先去重再入栈，保证「上一个访问」语义 */
export function pushVisitHistory(path: string) {
  if (!path) return;
  write([...read().filter(item => item !== path), path]);
}

/** 移除路径（页签关闭时同步，避免回到已关闭的页签） */
export function removeVisitHistory(path: string) {
  if (!path) return;
  write(read().filter(item => item !== path));
}

/** 清空访问历史（清空缓存 / 重置偏好时使用） */
export function clearVisitHistory() {
  write([]);
}

/**
 * 历史中最近访问过、且属于给定候选集合的路径（找不到返回空串）。
 *
 * 关闭页签的落点判定用它：候选是「当前仍在页签栏里」的页面路径，从栈顶向下
 * 取第一条命中——已被关闭的页签与未开页签的访问记录天然被排除。
 */
export function latestVisitedAmong(candidates: readonly string[]): string {
  if (!candidates.length) return "";
  const allowed = new Set(candidates);
  const list = read();
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (allowed.has(list[index])) return list[index];
  }
  return "";
}
