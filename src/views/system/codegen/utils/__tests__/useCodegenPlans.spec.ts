import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { useI18n } from "vue-i18n";
import type { CodegenFormState } from "../payload";
import { defaultFormState } from "../payload";
import type { SavedPlan } from "../plan-service";
import { useCodegenPlans } from "../useCodegenPlans";

/**
 * 代码生成方案 hook 特征测试：钉住返回面键顺序、保存载荷深拷贝、
 * 载入后的模型计划结果分支、更新/删除/导入的成功与失败提示。
 */

const state = vi.hoisted(() => ({
  listPlans: vi.fn(),
  savePlan: vi.fn(),
  removePlan: vi.fn(),
  importPlan: vi.fn(),
  planUpdate: vi.fn(),
  message: vi.fn()
}));

vi.mock("../plan-service", () => ({
  listPlans: (...args: never[]) => state.listPlans(...args),
  savePlan: (...args: never[]) => state.savePlan(...args),
  removePlan: (...args: never[]) => state.removePlan(...args),
  importPlan: (...args: never[]) => state.importPlan(...args)
}));
vi.mock("@/api/system/codegen", () => ({
  systemCodeGenApi: {
    planUpdate: (...args: never[]) => state.planUpdate(...args)
  }
}));
vi.mock("@/utils/message", () => ({ message: state.message }));
vi.mock("@/utils/apiError", () => ({
  normalizeError: (error: unknown) => ({
    detail: error instanceof Error ? error.message : "boom"
  })
}));

type TFunction = ReturnType<typeof useI18n>["t"];

const t = ((key: string, named?: Record<string, unknown>) =>
  named ? `${key}:${JSON.stringify(named)}` : key) as TFunction;

function savedPlan(overrides: Partial<SavedPlan> = {}): SavedPlan {
  return {
    pk: "p1",
    name: "方案A",
    savedAt: "2026-01-01",
    isShared: false,
    creatorName: "xadmin",
    state: defaultFormState(),
    ...overrides
  };
}

function setup(patch: Partial<CodegenFormState> = {}) {
  const stateValue: CodegenFormState = { ...defaultFormState(), ...patch };
  const pendingPlanState = ref<CodegenFormState | null>(null);
  const planError = ref("");
  const loadPlan = vi.fn().mockResolvedValue(undefined);
  const plans = useCodegenPlans({
    t,
    state: stateValue,
    pendingPlanState,
    planError,
    loadPlan
  });
  return { plans, stateValue, pendingPlanState, planError, loadPlan };
}

beforeEach(() => {
  state.listPlans.mockReset();
  state.savePlan.mockReset();
  state.removePlan.mockReset();
  state.importPlan.mockReset();
  state.planUpdate.mockReset();
  state.message.mockReset();
});

describe("useCodegenPlans 返回面", () => {
  it("键集与顺序固定", () => {
    const { plans } = setup();
    expect(Object.keys(plans)).toEqual([
      "savedPlans",
      "refreshPlans",
      "onSavePlan",
      "onLoadPlan",
      "onUpdatePlan",
      "onRemovePlan",
      "onImportPlans"
    ]);
  });
});

describe("refreshPlans / onSavePlan", () => {
  it("refreshPlans 写入服务端清单", async () => {
    const rows = [savedPlan()];
    state.listPlans.mockResolvedValue(rows);
    const { plans } = setup();
    await plans.refreshPlans();
    expect(state.listPlans).toHaveBeenCalledTimes(1);
    expect(plans.savedPlans.value).toEqual(rows);
  });

  it("保存：字段数组深拷贝后提交，成功后回写清单并提示", async () => {
    const rows = [savedPlan()];
    state.savePlan.mockResolvedValue(rows);
    const { plans, stateValue } = setup({
      model: "demo.Book",
      fields: [{ name: "name" }]
    });

    await plans.onSavePlan("方案A", true);
    const [name, payload, isShared] = state.savePlan.mock.calls[0];
    expect(name).toBe("方案A");
    expect(isShared).toBe(true);
    expect(payload).toMatchObject({
      model: "demo.Book",
      fields: [{ name: "name" }]
    });
    // 传参为浅拷贝：之后修改表单字段不污染已提交载荷
    expect(payload.fields).not.toBe(stateValue.fields);
    stateValue.fields.push({ name: "later" });
    expect(payload.fields).toHaveLength(1);

    expect(plans.savedPlans.value).toEqual(rows);
    expect(state.message).toHaveBeenCalledWith("codegen.planSaved", {
      type: "success"
    });
  });

  it("保存失败：统一带服务端 detail 的错误提示，清单不变", async () => {
    state.savePlan.mockRejectedValue(new Error("同名冲突"));
    const { plans } = setup();
    await plans.onSavePlan("方案A", false);
    expect(state.message).toHaveBeenCalledWith(
      'labels.labelValue:{"label":"codegen.planSaveFailed","value":"同名冲突"}',
      { type: "error" }
    );
    expect(plans.savedPlans.value).toEqual([]);
  });
});

describe("onLoadPlan", () => {
  it("载入后同步 state / pending 并深拷贝字段，再按模型装载字段计划", async () => {
    const plan = savedPlan({
      state: { ...defaultFormState(), model: "demo.Book", fields: [] }
    });
    const { plans, stateValue, pendingPlanState, loadPlan } = setup();
    await plans.onLoadPlan(plan);

    expect(loadPlan).toHaveBeenCalledWith("demo.Book");
    expect(stateValue.model).toBe("demo.Book");
    expect(pendingPlanState.value?.model).toBe("demo.Book");
    // state.fields 与 pending.state.fields 是不同数组（后续编辑互不影响）
    expect(stateValue.fields).not.toBe(pendingPlanState.value?.fields);
    expect(state.message).toHaveBeenCalledWith("codegen.planLoaded", {
      type: "success"
    });
  });

  it("无模型：不装载字段计划，仍提示方案已载入", async () => {
    const { plans, loadPlan } = setup();
    await plans.onLoadPlan(savedPlan());
    expect(loadPlan).not.toHaveBeenCalled();
    expect(state.message).toHaveBeenCalledWith("codegen.planLoaded", {
      type: "success"
    });
  });

  it("字段计划装载失败：只报失败原因，不再报方案已载入", async () => {
    const plan = savedPlan({
      state: { ...defaultFormState(), model: "demo.Book" }
    });
    const { plans, loadPlan, planError } = setup();
    loadPlan.mockImplementation(async () => {
      planError.value = "字段装载失败";
    });

    await plans.onLoadPlan(plan);
    expect(state.message).toHaveBeenCalledWith("字段装载失败", {
      type: "error"
    });
    expect(state.message).not.toHaveBeenCalledWith("codegen.planLoaded", {
      type: "success"
    });
  });
});

describe("onUpdatePlan", () => {
  it("成功：刷新清单并提示", async () => {
    state.planUpdate.mockResolvedValue({ code: 1000 });
    state.listPlans.mockResolvedValue([savedPlan()]);
    const { plans } = setup();

    await plans.onUpdatePlan("p1", { name: "新名" });
    expect(state.planUpdate).toHaveBeenCalledWith("p1", { name: "新名" });
    expect(state.listPlans).toHaveBeenCalledTimes(1);
    expect(state.message).toHaveBeenCalledWith("codegen.planUpdated", {
      type: "success"
    });
  });

  it("业务码非 1000：用服务端 detail 报错且不刷新", async () => {
    state.planUpdate.mockResolvedValue({ code: 1001, detail: "无权修改" });
    const { plans } = setup();

    await plans.onUpdatePlan("p1", { is_shared: true });
    expect(state.message).toHaveBeenCalledWith(
      'labels.labelValue:{"label":"codegen.planUpdateFailed","value":"无权修改"}',
      { type: "error" }
    );
    expect(state.listPlans).not.toHaveBeenCalled();
  });

  it("请求异常：收敛为 normalizeError 文案", async () => {
    state.planUpdate.mockRejectedValue(new Error("net down"));
    const { plans } = setup();
    await plans.onUpdatePlan("p1", {});
    expect(state.message).toHaveBeenCalledWith(
      'labels.labelValue:{"label":"codegen.planUpdateFailed","value":"net down"}',
      { type: "error" }
    );
  });
});

describe("onRemovePlan / onImportPlans", () => {
  it("删除成功：回写清单并提示", async () => {
    const rows = [savedPlan({ pk: "p2" })];
    state.removePlan.mockResolvedValue(rows);
    const { plans } = setup();
    await plans.onRemovePlan("p1");
    expect(state.removePlan).toHaveBeenCalledWith("p1");
    expect(plans.savedPlans.value).toEqual(rows);
    expect(state.message).toHaveBeenCalledWith("codegen.planDeleted", {
      type: "success"
    });
  });

  it("删除失败：错误提示且清单不变", async () => {
    state.removePlan.mockRejectedValue(new Error("不存在"));
    const { plans } = setup();
    await plans.onRemovePlan("p1");
    expect(state.message).toHaveBeenCalledWith(
      'labels.labelValue:{"label":"codegen.planDeleteFailed","value":"不存在"}',
      { type: "error" }
    );
    expect(plans.savedPlans.value).toEqual([]);
  });

  it("导入成功：导入后刷新清单并提示", async () => {
    state.importPlan.mockResolvedValue(2);
    state.listPlans.mockResolvedValue([savedPlan()]);
    const { plans } = setup();
    await plans.onImportPlans('{"name":"方案A"}');
    expect(state.importPlan).toHaveBeenCalledWith('{"name":"方案A"}');
    expect(state.listPlans).toHaveBeenCalledTimes(1);
    expect(state.message).toHaveBeenCalledWith("codegen.planImported", {
      type: "success"
    });
  });

  it("导入失败：错误提示且不刷新", async () => {
    state.importPlan.mockRejectedValue(new Error("格式非法"));
    const { plans } = setup();
    await plans.onImportPlans("[]");
    expect(state.message).toHaveBeenCalledWith(
      'labels.labelValue:{"label":"codegen.planImportFailed","value":"格式非法"}',
      { type: "error" }
    );
    expect(state.listPlans).not.toHaveBeenCalled();
  });
});
