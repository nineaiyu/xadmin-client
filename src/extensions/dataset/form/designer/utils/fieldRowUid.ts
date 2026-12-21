import type { FormField } from "@/extensions/dataset/api/dataset/dform";

/**
 * 字段行的稳定主键（el-table row-key 用）。
 *
 * 字段标识 `key` 在行内可编辑，且编辑过程中允许短暂重复：用它当 row-key 会让
 * 两行共用同一键，el-table 复用行后出现「改了这行、那行跟着变」的错位。
 * 这里按行对象记忆 uid（行对象在排序/上下移中保持同一引用），key 变化不影响行身份。
 * uid 只是表格内部标识，不写入 schema、不进入提交载荷。
 */
const uidByRow = new WeakMap<FormField, string>();
let sequence = 0;

/** 取字段行的稳定 uid（首次取用时分配） */
export function fieldRowUid(field: FormField): string {
  let uid = uidByRow.get(field);
  if (!uid) {
    sequence += 1;
    uid = `field-row-${sequence}`;
    uidByRow.set(field, uid);
  }
  return uid;
}
