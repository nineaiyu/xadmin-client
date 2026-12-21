import { ref, watch, type ComputedRef, type Ref, type ShallowRef } from "vue";
import type { Router } from "vue-router";
import type { GlobalSearchGroup, GlobalSearchItem } from "@/api/system/search";
import type { NavTarget } from "./commandPaletteRegistry";
import type { optionsItem } from "./types";

/**
 * 全局命中条目的次要信息（meta 各值以「 · 」拼接后展示在主文本右侧）：
 * 用户组的 meta 是昵称（`demo_0001` 后跟「张三」才可辨认），岗位是编码，
 * 审批/日志是模块与状态——均为分组声明辅证字段，空值不占位。
 */
export function globalItemMeta(
  item: Pick<GlobalSearchItem, "meta"> | null | undefined
): string {
  const meta = item?.meta;
  if (!meta) return "";
  return Object.values(meta)
    .filter(value => value !== null && value !== undefined)
    .map(value => String(value).trim())
    .filter(Boolean)
    .join(" · ");
}

/** 导航目标的来源快照（纯函数入参，便于单测直测） */
type NavSources = {
  /** 是否处于搜索态（有关键字） */
  searching: boolean;
  resultOptions: optionsItem[];
  globalGroups: GlobalSearchGroup[];
  askAiVisible: boolean;
  commandItems: { id: string; title: string; route?: string }[];
  historyOptions: optionsItem[];
};

/** 执行导航目标所需的承接方 */
type NavActions = {
  router: Router;
  goGlobalResult: (group: GlobalSearchGroup) => void;
  runAskAi: () => void;
  saveHistory: () => void;
  updateHistory: () => void;
  handleClose: () => void;
  runQuickAction: (id: string) => void;
};

/**
 * 导航目标序列：搜索态为菜单结果 + 全局搜索分组命中 + 问 AI（可见时）；
 * 否则为快捷动作 + 历史记录。
 */
function navTargetsOf({
  searching,
  resultOptions,
  globalGroups,
  askAiVisible,
  commandItems,
  historyOptions
}: NavSources): NavTarget[] {
  const targets: NavTarget[] = [];
  if (searching) {
    resultOptions.forEach(item =>
      targets.push({ key: item.path, kind: "result", payload: item })
    );
    globalGroups.forEach(group =>
      group.items.forEach(item =>
        targets.push({
          key: `global:${group.key}:${item.pk}`,
          kind: "global",
          payload: group
        })
      )
    );
    if (askAiVisible) {
      targets.push({ key: "ask:ai", kind: "askAi", payload: null });
    }
  } else {
    commandItems.forEach(item =>
      targets.push({ key: item.id, kind: "command", payload: item })
    );
    historyOptions.forEach(item =>
      targets.push({ key: item.path, kind: "history", payload: item })
    );
  }
  return targets;
}

/** 步进后的下标：空指针按方向落到首项 / 末项，越界循环 */
function nextNavIndex(
  targets: NavTarget[],
  currentKey: string,
  step: number
): number {
  const current = targets.findIndex(target => target.key === currentKey);
  if (current === -1) return step > 0 ? 0 : targets.length - 1;
  return (current + step + targets.length) % targets.length;
}

/** 结果 / 历史类目标按其在子列表中的下标滚动（选中项保持可见） */
function scrollToListItem(
  list: optionsItem[],
  key: string,
  scrollTo: (index: number) => void
) {
  const index = list.findIndex(item => item.path === key);
  if (index > -1) scrollTo(index);
}

/**
 * 执行导航目标：快捷动作 / 全局命中 / 问 AI 交给各自的承接方；
 * 菜单结果与历史先落历史再跳路由并关闭面板。
 */
function executeNavTarget(target: NavTarget, actions: NavActions) {
  if (target.kind === "command") {
    actions.runQuickAction(target.key);
    return;
  }
  if (target.kind === "global") {
    actions.goGlobalResult(target.payload as GlobalSearchGroup);
    return;
  }
  if (target.kind === "askAi") {
    actions.runAskAi();
    return;
  }
  if (target.kind === "result") {
    actions.saveHistory();
  } else {
    actions.updateHistory();
  }
  actions.router.push(target.key);
  actions.handleClose();
}

/**
 * 子列表选中态回写唯一导航指针：检索首项自动定位（useMenuSearch 设置 activePath）
 * 与鼠标移入（SearchResult / SearchHistory 更新 v-model）都只改各自的选中值，
 * 不回写 activeNav 时高亮项与 Enter 执行的 activeNav 脱节（Enter/点击无动作）。
 */
function bindSelectionSync(params: {
  keyword: Ref<string>;
  activeNav: Ref<string>;
  activePath: Ref<string>;
  historyPath: Ref<string>;
  resultOptions: ShallowRef<optionsItem[]>;
  historyOptions: ShallowRef<optionsItem[]>;
}) {
  const {
    keyword,
    activeNav,
    activePath,
    historyPath,
    resultOptions,
    historyOptions
  } = params;
  const sync = (path: string, list: optionsItem[]) => {
    if (list.some(item => item.path === path)) activeNav.value = path;
  };
  watch(
    activePath,
    path => {
      if (keyword.value && path) sync(path, resultOptions.value);
    },
    { flush: "sync" }
  );
  watch(
    historyPath,
    path => {
      if (!keyword.value && path) sync(path, historyOptions.value);
    },
    { flush: "sync" }
  );
}

/**
 * 命令面板键盘导航（自 useCommandPalette.ts 抽出）：唯一导航指针
 * （cmd:xx / 菜单路径 / global:<组>:<pk> / ask:ai / 历史路径）串联快捷动作、
 * 菜单结果、全局搜索分组、问 AI 与历史记录，↑↓ 循环移动、Enter 执行。
 * 目标序列、步进与执行口径见上方纯函数。
 */
export function createNavController({
  router,
  commandItems,
  keyword,
  resultOptions,
  historyOptions,
  globalGroups,
  activePath,
  historyPath,
  askAiVisible,
  scrollTo,
  goGlobalResult,
  runAskAi,
  saveHistory,
  updateHistory,
  handleClose,
  runQuickAction
}: {
  router: Router;
  commandItems: ComputedRef<{ id: string; title: string; route?: string }[]>;
  keyword: Ref<string>;
  resultOptions: ShallowRef<optionsItem[]>;
  historyOptions: ShallowRef<optionsItem[]>;
  globalGroups: ShallowRef<GlobalSearchGroup[]>;
  activePath: Ref<string>;
  historyPath: Ref<string>;
  askAiVisible: ComputedRef<boolean>;
  scrollTo: (index: number) => void;
  goGlobalResult: (group: GlobalSearchGroup) => void;
  runAskAi: () => void;
  saveHistory: () => void;
  updateHistory: () => void;
  handleClose: () => void;
  runQuickAction: (id: string) => void;
}) {
  /** 唯一导航指针：cmd:xx / 菜单路径 / global:<组>:<pk> / ask:ai / 历史路径 */
  const activeNav = ref("");
  const commandActive = ref("");
  const globalActive = ref("");
  const askAiActive = ref("");

  const navTargets = (): NavTarget[] =>
    navTargetsOf({
      searching: Boolean(keyword.value),
      resultOptions: resultOptions.value,
      globalGroups: globalGroups.value,
      askAiVisible: askAiVisible.value,
      commandItems: commandItems.value,
      historyOptions: historyOptions.value
    });

  // 导航指针 → 子列表 v-model（保持既有渲染组件的选中态/滚动）
  watch(activeNav, key => {
    commandActive.value = key.startsWith("cmd:") ? key : "";
    globalActive.value = key.startsWith("global:") ? key : "";
    askAiActive.value = key === "ask:ai" ? key : "";
    if (key.startsWith("global:") || key.startsWith("cmd:")) return;
    if (key === "ask:ai") return;
    if (keyword.value) activePath.value = key;
    else historyPath.value = key;
  });
  // 反向同步：子列表高亮变化（检索自动选中首项 / 鼠标移入）必须回写唯一导航指针
  bindSelectionSync({
    keyword,
    activeNav,
    activePath,
    historyPath,
    resultOptions,
    historyOptions
  });

  const moveNav = (step: number) => {
    const targets = navTargets();
    if (targets.length === 0) return;
    const target = targets[nextNavIndex(targets, activeNav.value, step)];
    activeNav.value = target.key;
    if (target.kind === "result") {
      scrollToListItem(resultOptions.value, target.key, scrollTo);
    } else if (target.kind === "history") {
      scrollToListItem(historyOptions.value, target.key, scrollTo);
    }
  };

  const handleEnter = () => {
    const target = navTargets().find(item => item.key === activeNav.value);
    if (!target) return;
    executeNavTarget(target, {
      router,
      goGlobalResult,
      runAskAi,
      saveHistory,
      updateHistory,
      handleClose,
      runQuickAction
    });
  };

  return {
    activeNav,
    commandActive,
    globalActive,
    askAiActive,
    handleEnter,
    handleUp: () => moveNav(-1),
    handleDown: () => moveNav(1)
  };
}
