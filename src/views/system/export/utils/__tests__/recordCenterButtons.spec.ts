// 必须位于首行：先登记环境替身，再加载夹具
import "./recordCenterMocks";
import { unref } from "vue";
import { isReactive } from "vue";
import type { RecordType } from "plus-pro-components";
import type { OperationButtonsRow } from "@/components/RePlusPage";
import { afterEach, describe, expect, it } from "vitest";

import {
  click,
  mountCenter,
  unmountAll,
  type CenterFixture
} from "./recordCenterHarness";
import { recordCenterMocks } from "./recordCenterMocks";

/** 按钮在给定行上是否显示（show 可能是函数或常量） */
const shown = (pane: CenterFixture, code: string, row: RecordType) => {
  const button = pane.button(code);
  const show = button.show;
  return unref(typeof show === "function" ? show(row, button) : show);
};

/** 按钮的 ElButton / ElLink 属性（props 可能是常量、函数或 ref） */
const propsOf = (button: OperationButtonsRow) => {
  const props = button.props;
  if (typeof props === "function") return props({}, button);
  return unref(props);
};

describe("下载中心操作按钮", () => {
  afterEach(unmountAll);

  it("固定为 重跑 / 下载 / 日志 三项，排在默认操作之后", async () => {
    const pane = await mountCenter();
    const props = pane.center.operationButtonsProps.value;
    expect(props).toMatchObject({ showNumber: 4, width: 280 });

    const buttons = props.buttons ?? [];
    expect(buttons.map(item => item.code)).toEqual([
      "rerun",
      "download",
      "log"
    ]);
    expect(buttons.map(item => item.text)).toEqual(["重跑", "下载", "日志"]);
    expect(buttons.map(item => item.index)).toEqual([3, 4, 5]);
    expect(buttons.map(item => propsOf(item)?.link)).toEqual([
      true,
      true,
      true
    ]);
    expect(buttons.map(item => propsOf(item)?.type)).toEqual([
      "primary",
      "primary",
      "info"
    ]);
  });

  it("重跑只对失败 / 已撤销的终态行显示", async () => {
    const pane = await mountCenter();
    const visible = (status: string) =>
      shown(pane, "rerun", { status: { value: status } });

    expect(visible("FAILURE")).toBe(true);
    expect(visible("FAILED")).toBe(true);
    expect(visible("REVOKED")).toBe(true);
    expect(visible("SUCCESS")).toBe(false);
    expect(visible("RUNNING")).toBe(false);
    expect(visible("PENDING")).toBe(false);
  });

  it("没有任务重跑权限时不显示重跑", async () => {
    const pane = await mountCenter({ auth: { canRerun: false } });

    expect(shown(pane, "rerun", { status: { value: "FAILURE" } })).toBe(false);
  });

  it("重跑：按导出页签走 export 类型，成功后提示并刷新列表", async () => {
    const { rerun, message } = recordCenterMocks();
    const pane = await mountCenter();

    await click(pane.button("rerun"), {
      pk: 12,
      status: { value: "FAILURE" }
    });

    expect(rerun).toHaveBeenCalledWith("export", "12");
    expect(message).toHaveBeenCalledWith("已提交重跑", { type: "success" });
    expect(pane.handleGetData).toHaveBeenCalledTimes(1);
  });

  it("导入记录页签的重跑走 import 类型", async () => {
    const { rerun } = recordCenterMocks();
    const pane = await mountCenter({ tab: "import" });

    await click(pane.button("rerun"), { pk: 3 });

    expect(rerun).toHaveBeenCalledWith("import", "3");
  });

  it("行主键优先取 pk，缺失时退回 id，都没有则传空串", async () => {
    const { rerun } = recordCenterMocks();
    const pane = await mountCenter();

    await click(pane.button("rerun"), { pk: 1, id: 9 });
    await click(pane.button("rerun"), { id: 9 });
    await click(pane.button("rerun"), {});

    expect(rerun.mock.calls).toEqual([
      ["export", "1"],
      ["export", "9"],
      ["export", ""]
    ]);
  });

  it("重跑被拒时提示后端给的原因，不刷新列表", async () => {
    const pane = await mountCenter();
    const { rerun, message } = recordCenterMocks();
    rerun.mockResolvedValue({ code: 1001, detail: "任务正在执行" });

    await click(pane.button("rerun"), { pk: 12 });

    expect(message).toHaveBeenCalledWith("任务正在执行", { type: "error" });
    expect(pane.handleGetData).not.toHaveBeenCalled();
  });

  it("重跑被拒且没有原因时回退通用失败文案", async () => {
    const pane = await mountCenter();
    recordCenterMocks().rerun.mockResolvedValue({ code: 1001 });

    await click(pane.button("rerun"), { pk: 12 });

    expect(recordCenterMocks().message).toHaveBeenCalledWith("执行失败", {
      type: "error"
    });
  });

  it("重跑请求异常不外泄未处理拒绝：归一化为错误提示", async () => {
    const pane = await mountCenter();
    recordCenterMocks().rerun.mockRejectedValue(new Error("网络异常"));

    await click(pane.button("rerun"), { pk: 12 });

    expect(recordCenterMocks().message).toHaveBeenCalledWith("网络异常", {
      type: "error"
    });
    expect(pane.handleGetData).not.toHaveBeenCalled();
  });

  it("下载受 download 权限控制：点击调用记录接口的下载", async () => {
    const pane = await mountCenter();

    expect(shown(pane, "download", {})).toBe(true);
    await click(pane.button("download"), { pk: 7 });

    expect(pane.download).toHaveBeenCalledWith(7);
    expect(recordCenterMocks().message).not.toHaveBeenCalled();
  });

  it("没有下载权限时不显示下载", async () => {
    const pane = await mountCenter({ auth: { download: false } });

    expect(shown(pane, "download", {})).toBe(false);
  });

  it("下载失败不外泄未处理拒绝（提示由 http 拦截器统一负责）", async () => {
    const pane = await mountCenter();
    pane.download.mockRejectedValue(new Error("业务失败"));

    // 按钮回调显式吞掉拒绝：若有未处理拒绝，vitest 会把它判为整轮失败
    await click(pane.button("download"), { pk: 7 });

    expect(pane.download).toHaveBeenCalledWith(7);
    expect(recordCenterMocks().message).not.toHaveBeenCalled();
  });

  it("日志受 log 权限控制：打开任务日志弹窗，标题带页签文案", async () => {
    const { openTaskLogDialog } = recordCenterMocks();
    const pane = await mountCenter();

    expect(shown(pane, "log", {})).toBe(true);
    await click(pane.button("log"), { pk: 12, name: "报表.xlsx" });

    expect(openTaskLogDialog).toHaveBeenCalledWith(12, "报表.xlsx 导出日志");
  });

  it("导入记录页签的文案随页签：下载为错误报告，日志标题为导入日志", async () => {
    const { openTaskLogDialog } = recordCenterMocks();
    const pane = await mountCenter({ tab: "import" });

    expect(pane.button("download").text).toBe("错误报告");
    await click(pane.button("log"), { pk: 5, name: "用户.xlsx" });
    expect(openTaskLogDialog).toHaveBeenCalledWith(5, "用户.xlsx 导入日志");
  });

  it("没有日志权限时不显示日志", async () => {
    const pane = await mountCenter({ auth: { log: false } });

    expect(shown(pane, "log", {})).toBe(false);
  });

  it("列表鉴权与记录接口原样透出：api 包装为响应式对象", async () => {
    const pane = await mountCenter();

    expect(pane.center.auth).toEqual({ download: true, log: true });
    expect(pane.center.api.download).toBe(pane.download);
    expect(isReactive(pane.center.api)).toBe(true);
  });
});
