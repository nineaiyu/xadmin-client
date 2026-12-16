import { getCurrentScope, onScopeDispose, ref, shallowRef } from "vue";

import { isSuccess } from "@/api/types";
import { normalizeError } from "@/utils/apiError";
import type { DataEnvelope } from "@/api/types";

/**
 * 远程分页列表原语（抽屉 / 弹窗内的只读列表；非表格页数据块）。
 *
 * 口径与 RePlusPage 的列表请求一致：统一信封判定（isSuccess）、异常归一
 * （normalizeError，网络错误与业务失败同分支）、**成功才替换行与总数**、
 * **请求序号守卫**（快速切页 / 连续触发时只接纳最新一次响应，防旧响应覆盖）、
 * **loading 收口**（只有最新一次请求能熄灯；被取代的旧请求不提前熄灯；
 * 同步抛错与作用域销毁同样复位，避免挂起请求让 loading 永久停留）。
 *
 * 响应 data 形态因接口契约而异（分页对象 / 裸数组 / 自定义键），故声明为
 * `unknown`，由调用点经 `pickRows`（必填）与 `pickTotal` 显式提取——
 * 类型转换点集中且显式，避免在泛型约束里做隐式结构兼容。
 */

/** 分页响应信封（= 公共 `DataEnvelope`；保留本名以贴合列表语境） */
export type PagedResponse = DataEnvelope;

export function usePagedList<TRow>(options: {
  /** 请求：分页参数（额外过滤参数由调用方闭包携带） */
  fetch: (params: { page: number; size: number }) => Promise<PagedResponse>;
  /** 行数组提取（必填：data 形态由接口契约决定） */
  pickRows: (res: PagedResponse) => TRow[];
  /** 总数提取（缺省取 data.total；缺失按 0） */
  pickTotal?: (res: PagedResponse) => number;
  /** 每页条数（默认 10） */
  pageSize?: number;
  /** 失败回调（业务失败与网络异常归一后统一回调；缺省静默） */
  onFail?: (res: PagedResponse) => void;
}) {
  const loading = ref(false);
  const page = ref(1);
  const size = ref(options.pageSize ?? 10);
  const total = ref(0);
  const rows = shallowRef<TRow[]>([]);

  let seq = 0;
  /** 宿主作用域已销毁：挂起请求的响应落地后不再写状态（也不再熄灯） */
  let disposed = false;

  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true;
      // 卸载即收口：挂起的请求可能永不落地，不能让 loading 永久停留
      loading.value = false;
    });
  }

  const pickTotal =
    options.pickTotal ??
    ((res: PagedResponse) =>
      (res.data as { total?: number } | null)?.total ?? 0);

  /** 加载（resetPage=true 时回第一页）；返回是否成功（失败保持现状，不自动提示） */
  async function load(resetPage = false): Promise<boolean> {
    if (resetPage) page.value = 1;
    const current = ++seq;
    loading.value = true;
    try {
      const res = await options
        .fetch({ page: page.value, size: size.value })
        .catch(normalizeError);
      if (disposed) return false;
      // 被更新请求取代：丢弃本次结果，loading 交给最新一次请求收口
      if (current !== seq) return false;
      if (!isSuccess(res)) {
        options.onFail?.(res as PagedResponse);
        return false;
      }
      const envelope = res as PagedResponse;
      rows.value = options.pickRows(envelope);
      total.value = pickTotal(envelope);
      return true;
    } catch {
      // 同步抛错的 fetch / 行提取异常：与网络失败同口径（保持现状、不外抛），
      // 否则调用点的 loading 会永久停留
      return false;
    } finally {
      // 只有最新请求能熄灯：旧请求提前返回不得盖掉最新请求的加载态
      if (current === seq && !disposed) loading.value = false;
    }
  }

  /** 切页（直接绑定 el-pagination 的 current-change） */
  async function setPage(next: number) {
    page.value = Math.max(1, next);
    return load();
  }

  /** 改每页条数（绑定 size-change；回第一页） */
  async function setSize(next: number) {
    size.value = next;
    page.value = 1;
    return load();
  }

  return { loading, page, size, total, rows, load, setPage, setSize };
}
