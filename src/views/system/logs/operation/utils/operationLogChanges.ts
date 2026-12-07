/** 解析审计字段 diff 为对照表行：序列化输出为 {field: {old, new}}，容错字符串形态 */
export function parseChanges(
  value: unknown
): Array<{ field: string; old: string; new: string }> {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  return Object.entries(raw as Record<string, unknown>).map(([field, diff]) => {
    const record = (diff ?? {}) as { old?: unknown; new?: unknown };
    return {
      field,
      old: record.old == null ? "—" : String(record.old),
      new: record.new == null ? "—" : String(record.new)
    };
  });
}
