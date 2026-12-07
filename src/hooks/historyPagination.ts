import { nextTick, type Ref } from "vue";

/**
 * 消息历史分页的实现域（聊天室 / AI 控制台共用，接线见 useHistoryPagination）：
 * before_id 游标向上翻页、保留滚动位置。消息数组与滚动状态由调用方持有，
 * 本层只负责拉取与拼接（域差异经 fetchPage 注入，业务成功码的判定也在
 * fetchPage 内完成：成功返回数据面，失败返回 null）。
 */

/** 历史分页每页条数（两线同口径：首屏与上翻各取 20 条） */
const PAGE_SIZE = 20;

/** 一页历史结果。null 表示业务失败：本层不改写既有集合与 hasMore。 */
export interface HistoryPage<T> {
  results: T[];
  hasMore: boolean;
}

/** 拉取一页：initial 为首屏整表替换，否则以 before_id 游标前插旧页 */
export type FetchHistoryPage<T, Scope> = (
  query: { beforeId?: number; limit: number; initial: boolean },
  scope: Scope
) => Promise<HistoryPage<T> | null>;

/** 分页 hook 的入参：调用方持有的消息数组与滚动状态，以及域差异的注入点 */
export interface HistoryPaginationOptions<T, Scope> {
  messages: Ref<T[]>;
  scroller: Ref<HTMLElement | null>;
  pendingCount: Ref<number>;
  scrollToBottom: () => void;
  fetchPage: FetchHistoryPage<T, Scope>;
  /** 上翻页时的域上下文（聊天室取当前会话，助手页取当前入口） */
  scopeForLoadMore: () => Scope;
}

/** 拉取过程读写的全部状态：入参 + 加载态 + 首屏请求令牌 */
export interface HistoryPaginationState<
  T extends { id: number },
  Scope
> extends HistoryPaginationOptions<T, Scope> {
  hasMore: Ref<boolean>;
  loadingHistory: Ref<boolean>;
  loadingMore: Ref<boolean>;
  /** 首屏历史加载失败（业务码失败或网络异常）：空态文案必须与「确实没有消息」区分 */
  loadFailed: Ref<boolean>;
  /** 首屏历史请求令牌：只允许最新一次首屏回填 */
  historySeq: { value: number };
}

/**
 * 首屏历史：整表替换消息并复位待读计数，完成后滚动到底。
 * 过期响应（令牌已变）直接丢弃：快速 A→B 切会话时，A 的慢响应不得把 A 的历史
 * 写进 B 的消息区（上翻有令牌守卫，首屏此前没有）。
 */
/**
 * 首屏结果与「加载期间已到达的消息」合并：首屏查询发起早于这些消息，返回页里没有它们，
 * 直接整表替换会把刚上屏的乐观气泡 / 广播消息吞掉（聊天室实测竞态）。同 id 以首屏为准。
 */
function mergeFirstPage<T extends { id: number }>(
  page: T[],
  arrived: T[]
): T[] {
  if (arrived.length === 0) return page;
  const seen = new Set(page.map(item => item.id));
  const pending = arrived.filter(item => !seen.has(item.id));
  return pending.length ? [...page, ...pending] : page;
}

export async function loadHistoryPage<T extends { id: number }, Scope>(
  state: HistoryPaginationState<T, Scope>,
  scope: Scope
): Promise<void> {
  const { messages, pendingCount, fetchPage, scrollToBottom } = state;
  const seq = ++state.historySeq.value;
  state.loadingHistory.value = true;
  state.loadFailed.value = false;
  messages.value = [];
  pendingCount.value = 0;
  try {
    const page = await fetchPage({ limit: PAGE_SIZE, initial: true }, scope);
    if (seq !== state.historySeq.value) return;
    if (page) {
      // 首屏请求期间到达的消息（乐观上屏 / WS 广播）追加到页尾，不随整表替换丢失
      messages.value = mergeFirstPage(page.results, messages.value);
      state.hasMore.value = page.hasMore;
    } else {
      state.loadFailed.value = true;
    }
  } catch {
    // 网络异常不逃逸出首屏加载（调用方无 catch 会成为 unhandled rejection）；
    // 错误提示由 http 层统一给出，这里只记录失败态供空态文案区分
    if (seq === state.historySeq.value) state.loadFailed.value = true;
  } finally {
    if (seq === state.historySeq.value) {
      state.loadingHistory.value = false;
    }
  }
  if (seq !== state.historySeq.value) return;
  await nextTick();
  scrollToBottom();
}

/**
 * 上翻一页旧消息：以首条 id 作游标前插，并按新增内容的高度差补回 scrollTop。
 * 响应到来时若首屏令牌已变（期间切了会话）直接丢弃。
 */
export async function loadPreviousPage<T extends { id: number }, Scope>(
  state: HistoryPaginationState<T, Scope>
): Promise<void> {
  const { messages, scroller, fetchPage, scopeForLoadMore } = state;
  if (
    !state.hasMore.value ||
    state.loadingMore.value ||
    !messages.value.length
  ) {
    return;
  }
  const firstId = messages.value[0]?.id;
  if (!firstId || firstId < 0) return;
  state.loadingMore.value = true;
  const seq = state.historySeq.value;
  const container = scroller.value;
  const previousHeight = container?.scrollHeight ?? 0;
  const previousTop = container?.scrollTop ?? 0;
  try {
    const page = await fetchPage(
      { beforeId: firstId, limit: PAGE_SIZE, initial: false },
      scopeForLoadMore()
    );
    if (seq !== state.historySeq.value) return;
    if (page) {
      messages.value = [...page.results, ...messages.value];
      state.hasMore.value = page.hasMore;
      await nextTick();
      // 保持视觉位置：新增内容的高度差补回 scrollTop
      if (container) {
        container.scrollTop =
          previousTop + (container.scrollHeight - previousHeight);
      }
    }
  } finally {
    state.loadingMore.value = false;
  }
}
