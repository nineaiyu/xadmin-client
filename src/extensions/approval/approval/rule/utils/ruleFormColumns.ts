import type { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";
import {
  activeColumn,
  impactColumn,
  levelsColumn,
  methodsColumn,
  pathPatternsColumn,
  priorityColumn
} from "./ruleFormColumnRenderers";

type TFunction = ReturnType<typeof useI18n>["t"];

/** 影响面预览用的可编辑草稿（与表单字段同步，供按钮读取实时值） */
export type RuleImpactDraft = {
  pk?: string;
  path_patterns: string[];
  methods: string[];
  priority: number;
  is_active: boolean;
};

export const createRuleImpactDraft = (): RuleImpactDraft => ({
  path_patterns: [],
  methods: [],
  priority: 0,
  is_active: true
});

export const syncRuleImpactDraft = (
  draft: RuleImpactDraft,
  row?: RecordType | null
) => {
  const source = (row ?? {}) as Record<string, unknown>;
  draft.pk = source.pk ? String(source.pk) : undefined;
  draft.path_patterns = Array.isArray(source.path_patterns)
    ? (source.path_patterns as string[])
    : [];
  draft.methods = Array.isArray(source.methods)
    ? (source.methods as string[])
    : [];
  draft.priority = Number(source.priority ?? 0) || 0;
  draft.is_active = source.is_active !== false;
};

/**
 * 审批规则表单的字段渲染器（自 useRuleFormOptions 抽出，行数门禁）：
 * - `path_patterns`（JSON）→ 接口清单勾选 + 自定义正则编辑器；
 * - `methods`（JSON）→ 固定候选多选；
 * - `levels`（嵌套级次子表）→ 级次编辑器 + 载荷适配层；
 * - `impact_preview`（扩展字段）→ 草稿实时影响面预览。
 * 各列渲染器见 ruleFormColumnRenderers.ts。
 */
export function buildRuleFormColumns({
  t,
  draft,
  canPreview
}: {
  t: TFunction;
  draft: RuleImpactDraft;
  canPreview: boolean;
}) {
  return {
    path_patterns: pathPatternsColumn(t, draft),
    methods: methodsColumn(t, draft),
    priority: priorityColumn(draft),
    is_active: activeColumn(draft),
    levels: levelsColumn(t),
    impact_preview: impactColumn(t, draft, canPreview)
  };
}
