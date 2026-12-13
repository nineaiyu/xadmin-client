/**
 * LDAP 同步摘要的可读化（后端 `LDAP:sync` 审计里的 changes → 单行文本）。
 *
 * 摘要键由后端 `run_ldap_sync` 固定产出（见 `identity/ldap/sync.py`），前端不
 * 逐键翻译：管理面只需要「本轮发生了什么」，未知键按字母序补在末尾，后端新增
 * 计数项时无需同步改前端。0 值不占位置，避免每轮都是十几个 0 噪音。
 */
const SUMMARY_ORDER = [
  "total_entries",
  "created_users",
  "updated_users",
  "restored_users",
  "deactivated_users",
  "soft_deleted_users",
  "conflict_users",
  "skipped_users",
  "created_depts",
  "updated_depts",
  "deactivated_depts",
  "roles_added",
  "roles_removed"
];

const orderOf = (key: string) => {
  const index = SUMMARY_ORDER.indexOf(key);
  return index === -1 ? SUMMARY_ORDER.length : index;
};

/** 摘要 → 「键 值 · 键 值」；无有效计数（含跳过）时返回空串。 */
export function formatSyncSummary(summary: unknown): string {
  if (!summary || typeof summary !== "object") return "";
  return Object.entries(summary as Record<string, unknown>)
    .filter(([, value]) => typeof value === "number" && value !== 0)
    .sort(([left], [right]) => {
      const delta = orderOf(left) - orderOf(right);
      return delta === 0 ? left.localeCompare(right) : delta;
    })
    .map(([key, value]) => `${key} ${value as number}`)
    .join(" · ");
}
