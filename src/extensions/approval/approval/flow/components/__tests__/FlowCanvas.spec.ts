import { mount } from "@vue/test-utils";
import { nextTick, reactive } from "vue";
import { describe, expect, it, vi } from "vitest";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, te: () => true })
}));

/* 画布几何状态由 vue-flow 内部持有：这里是它的替身，可按节点 id 预置坐标 */
const flowState = vi.hoisted(() => ({
  nodes: [] as Array<{ id: string; position: { x: number; y: number } }>
}));

vi.mock("@vue-flow/core", () => ({
  VueFlow: {
    name: "VueFlow",
    props: ["nodes", "edges"],
    template: "<div><slot /></div>"
  },
  useVueFlow: () => ({
    getNodes: {
      get value() {
        return flowState.nodes;
      }
    }
  })
}));
vi.mock("@vue-flow/background", () => ({
  Background: { name: "Background", template: "<div />" }
}));

import FlowCanvas from "../FlowCanvas.vue";
import { createEmptyNode } from "../flowConfig";

const node = (name: string) => ({ ...createEmptyNode(), name });

const canvasIds = (wrapper: ReturnType<typeof mount>) =>
  (
    wrapper.findComponent({ name: "VueFlow" }).props("nodes") as Array<{
      id: string;
    }>
  ).map(item => item.id);

const syncLayout = (wrapper: ReturnType<typeof mount>) => {
  // 从组件实例的 exposed 面取内部方法：setup 返回的方法不在公共实例类型上，
  // 走 $ 的内部实例可避免 `as unknown as` 双重断言
  const exposed = wrapper.vm.$.exposed as
    { syncLayout?: () => void } | undefined;
  exposed?.syncLayout?.();
};

describe("流程画布节点身份", () => {
  it("节点 id 取稳定 uid：上移 / 删除后 id 跟着节点走，不按下标重排", async () => {
    const first = node("初审");
    const second = node("复审");
    const third = node("终审");
    const nodes = reactive([first, second, third]);
    const wrapper = mount(FlowCanvas, { props: { nodes } });

    const initial = canvasIds(wrapper);
    expect(new Set(initial).size).toBe(3);
    // 不按下标生成：id 与「第几个节点」无关
    expect(initial).not.toEqual(["1", "2", "3"]);

    // 上移：第三行换到首位（三个 id 都还在，只是顺序按数组走）
    nodes.unshift(nodes.pop()!);
    await nextTick();
    const moved = canvasIds(wrapper);
    expect(moved).toEqual([initial[2], initial[0], initial[1]]);

    // 删除首行（即上面刚上移过来的 third）
    nodes.shift();
    await nextTick();
    const afterRemove = canvasIds(wrapper);
    expect(afterRemove).toEqual([initial[0], initial[1]]);
    expect(afterRemove).not.toContain(initial[2]);
  });

  it("坐标回写按 uid 匹配：删除行后残留几何不写到占用其下标的节点", async () => {
    const first = node("初审");
    const second = node("复审");
    const third = node("终审");
    const nodes = reactive([first, second, third]);
    const wrapper = mount(FlowCanvas, { props: { nodes } });
    const ids = canvasIds(wrapper);

    // 画布现场：三行各自拖到互不相同的坐标
    flowState.nodes = [
      { id: ids[0], position: { x: 0, y: 0 } },
      { id: ids[1], position: { x: 100, y: 10 } },
      { id: ids[2], position: { x: 200, y: 20 } }
    ];
    // 列表模式删掉首行：后续节点整体前移一个下标
    nodes.shift();
    syncLayout(wrapper);

    expect(second.layout).toEqual({ x: 100, y: 10 });
    expect(third.layout).toEqual({ x: 200, y: 20 });
    // 已删除的首行不会被画布残留几何写回
    expect(first.layout).toEqual({});
  });
});
