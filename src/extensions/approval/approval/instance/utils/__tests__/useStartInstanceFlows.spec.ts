import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 发起申请弹窗数据源单测：流程清单与字典候选项的失败分支。
 *
 * 两个请求都遵循「失败不打断」口径——流程请求失败保持空态并收口 loading，
 * 字典失败降级为空候选且不影响后续字段（提交侧由后端 fail-closed 兜底）。
 */

const availableFlowsSpy = vi.fn();
const getDictItemsSpy = vi.fn();

vi.mock("@/api/approval/approvalFlow", () => ({
  approvalInstanceApi: { availableFlows: () => availableFlowsSpy() }
}));

vi.mock("@/utils/dict", () => ({
  getDictItems: (code: string) => getDictItemsSpy(code)
}));

import { useStartInstanceFlows } from "../useStartInstanceFlows";

describe("useStartInstanceFlows", () => {
  beforeEach(() => {
    availableFlowsSpy.mockReset();
    getDictItemsSpy.mockReset();
  });

  it("流程请求失败时保持空态并收口 loading", async () => {
    availableFlowsSpy.mockRejectedValue(new Error("network"));
    const { loading, flows, loadFlows } = useStartInstanceFlows();
    expect(loading.value).toBe(false);
    await loadFlows();
    expect(flows.value).toEqual([]);
    expect(loading.value).toBe(false);
  });

  it("成功分支按契约收窄为流程行；data 非数组时也保持空态", async () => {
    availableFlowsSpy.mockResolvedValue({
      code: 1000,
      data: [
        {
          pk: "f1",
          name: "报销流程",
          code: "EXPENSE",
          form_schema: [{ key: "amount", type: "number" }]
        }
      ]
    });
    const ok = useStartInstanceFlows();
    await ok.loadFlows();
    expect(ok.flows.value.map(row => row.pk)).toEqual(["f1"]);
    expect(ok.flows.value[0].form_schema?.[0].key).toBe("amount");
    expect(ok.loading.value).toBe(false);

    availableFlowsSpy.mockResolvedValue({ code: 1000, data: { pk: "f1" } });
    const malformed = useStartInstanceFlows();
    await malformed.loadFlows();
    expect(malformed.flows.value).toEqual([]);
  });

  it("字典请求失败降级为空候选，不中断后续字段", async () => {
    getDictItemsSpy
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce([{ label: "甲", value: "1" }]);
    const { dictOptions, loadDicts } = useStartInstanceFlows();
    await loadDicts([
      { key: "a", dict: "dict_a" },
      { key: "b", dict: " dict_b " }
    ]);
    expect(getDictItemsSpy).toHaveBeenNthCalledWith(1, "dict_a");
    // 字典编码去空白后再取
    expect(getDictItemsSpy).toHaveBeenNthCalledWith(2, "dict_b");
    expect(dictOptions["dict_a"]).toEqual([]);
    expect(dictOptions["dict_b"]).toEqual([{ label: "甲", value: "1" }]);
  });
});
